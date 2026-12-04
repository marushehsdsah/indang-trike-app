const mongoose = require('mongoose');
const { MESSAGE_RETENTION_DAYS } = require('../utils/chat');
const { DRIVER_DOCUMENTS } = require('../utils/driverDocuments');
const { REGISTERED_DRIVERS_COLLECTION } = require('../utils/registeredDrivers');
const { isStaff } = require('../utils/roles');

// Every account once had a mobile number, unique across all of them (index
// phone_1). Staff now log in with a username and may have none, so a number
// is unique only among the accounts that have one. An index from before is
// dropped here, before createModels: a model starts building its indexes as
// soon as it is made, and the old index would stop that, and the server.
async function relaxPhoneIndex(connection) {
  const users = connection.db.collection('users');
  let indexes;
  try { indexes = await users.indexes(); }
  catch (error) { if (error.codeName === 'NamespaceNotFound') return; throw error; }
  if (indexes.some((index) => index.name === 'phone_1' && !index.partialFilterExpression)) await users.dropIndex('phone_1');
}

function createModels(connection) {
  const { Schema } = mongoose;
  const userSchema = new Schema({
    // Passengers and drivers log in with their mobile number. Staff log in
    // with `username` instead (utils/username.js), so a number is optional for
    // them and logs nothing in; one kept on a staff account is only contact
    // information. Both are unique among the accounts that have one (indexes below).
    phone: { type: String, required() { return !isStaff(this.role); } }, password: { type: String, required: true },
    username: String,
    firstName: { type: String, default: '' }, lastName: { type: String, default: '' }, email: { type: String, default: '' },
    // Staff accounts are added only in the database (utils/roles.js; see
    // scripts/staff-account.js), with no email: a superadmin, or an admin of
    // the one TODA in `toda`. Sign-up offers passenger or driver.
    role: { type: String, enum: ['passenger', 'driver', 'admin', 'superadmin'], default: 'passenger' },
    plate: String, toda: String, capacity: { type: Number, default: 4 },
    // The franchise (MTOP) number a driver signs up with (utils/registeredDrivers.js),
    // for admins to find them in their TODA's registered drivers.
    franchiseNo: String,
    // The one test driver who may switch TODAs from the profile, to check each
    // TODA's zone. Set only by scripts/create-toda-tester.js, never by the API.
    todaTester: { type: Boolean, default: false },
    available: { type: Boolean, default: false }, location: Schema.Types.Mixed,
    locationAvailable: { type: Boolean, default: false },
    // Running totals of the ratings this user has received; see utils/rating.js.
    ratingSum: { type: Number, default: 0 }, ratingCount: { type: Number, default: 0 },
    // How many times offensive words were censored from what this user sent
    // (utils/profanity.js); shown to admins.
    languageWarnings: { type: Number, default: 0 },
    // Upheld driver reports against this passenger (utils/reports.js), and the
    // penalty they brought: barred until suspendedUntil, or disabled for good.
    offenses: { type: Number, default: 0 }, suspendedUntil: Date, disabled: { type: Boolean, default: false },
    // A driver who signs up waits as "pending" until an admin approves them;
    // drivers without it (those from before approval) count as approved. A
    // driver an admin suspends is disabled, and terminatedAt says so.
    approval: { type: String, enum: ['pending', 'approved'] }, approvedAt: Date,
    terminatedAt: Date, terminationReason: String,
    // The profile picture: a small square JPEG, loaded only when asked for
    // (GET /api/users/:id/photo); photoAt changes with each new one.
    photo: { type: Buffer, select: false }, photoAt: Date,
  }, { timestamps: true, bufferCommands: false });
  const whenSet = (field) => ({ unique: true, partialFilterExpression: { [field]: { $type: 'string' } } });
  userSchema.index({ phone: 1 }, whenSet('phone'));
  userSchema.index({ username: 1 }, whenSet('username'));
  const sessionSchema = new Schema({
    tokenHash: { type: String, unique: true, required: true },
    userId: { type: Schema.Types.ObjectId, required: true, index: true },
    expiresAt: { type: Date, required: true, expires: 0 },
  }, { timestamps: true, bufferCommands: false });
  // The server checks expiresAt with its own clock; the database only clears
  // codes out a day after sending, so a server clock that runs behind the
  // database's cannot delete a fresh code.
  const CODE_CLEANUP_SECONDS = 24 * 60 * 60;
  // The code emailed to someone signing up; the account is created only with it.
  const emailCodeSchema = new Schema({
    email: { type: String, required: true, unique: true }, codeHash: { type: String, required: true },
    attempts: { type: Number, default: 0 }, sentAt: { type: Date, required: true, expires: CODE_CLEANUP_SECONDS },
    expiresAt: { type: Date, required: true },
  }, { timestamps: true, bufferCommands: false });
  // The code emailed for a forgotten password, tied to the account it resets.
  const resetCodeSchema = new Schema({
    email: { type: String, required: true, unique: true }, codeHash: { type: String, required: true },
    userId: { type: Schema.Types.ObjectId, required: true },
    attempts: { type: Number, default: 0 }, sentAt: { type: Date, required: true, expires: CODE_CLEANUP_SECONDS },
    expiresAt: { type: Date, required: true },
  }, { timestamps: true, bufferCommands: false });
  const rideSchema = new Schema({
    passengerId: { type: String, required: true }, driverId: String, driverSlot: String,
    idempotencyKey: { type: String, required: true },
    active: { type: Boolean, default: true },
    status: { type: String, default: 'searching', enum: ['searching', 'accepted', 'arrived', 'in_progress', 'completed', 'cancelled', 'no_driver'] },
    version: { type: Number, default: 1 }, trip: Schema.Types.Mixed, route: Schema.Types.Mixed,
    passengers: Number, note: String, fare: Number, fareDetails: Schema.Types.Mixed,
    offerId: String, offerExpiresAt: Date, searchExpiresAt: Date, attemptedDrivers: { type: [String], default: [] },
    acceptedAt: Date, arrivedAt: Date, startedAt: Date, completedAt: Date, cancelledAt: Date,
    cancelledBy: String, cancellationReason: String,
  }, { timestamps: true, bufferCommands: false });
  rideSchema.index({ passengerId: 1, idempotencyKey: 1 }, { unique: true });
  rideSchema.index({ passengerId: 1 }, { unique: true, partialFilterExpression: { active: true } });
  rideSchema.index({ driverSlot: 1 }, { unique: true, partialFilterExpression: { active: true, driverSlot: { $type: 'string' } } });
  rideSchema.index({ driverId: 1, createdAt: -1 });
  // One rating per participant per ended ride (completed, or cancelled with a
  // driver), of the other participant.
  // flagged marks a safety report for admins.
  const ratingSchema = new Schema({
    rideId: { type: String, required: true }, raterId: { type: String, required: true }, rateeId: { type: String, required: true, index: true },
    raterRole: { type: String, enum: ['passenger', 'driver'], required: true },
    stars: { type: Number, required: true, min: 1, max: 5 }, tags: { type: [String], default: [] }, comment: { type: String, default: '' },
    flagged: { type: Boolean, default: false },
  }, { timestamps: true, bufferCommands: false });
  ratingSchema.index({ rideId: 1, raterId: 1 }, { unique: true });
  ratingSchema.index({ flagged: 1, createdAt: -1 });
  // A trip chat message between a ride's passenger and driver (utils/chat.js):
  // typed text or a quick-reply key. The sender's clientId makes a retried
  // send idempotent. sentAt is the server's clock; the database deletes a
  // message MESSAGE_RETENTION_DAYS after it.
  const messageSchema = new Schema({
    rideId: { type: String, required: true }, senderId: { type: String, required: true }, recipientId: { type: String, required: true },
    senderRole: { type: String, enum: ['passenger', 'driver'], required: true },
    clientId: { type: String, required: true }, text: String, preset: String,
    sentAt: { type: Date, required: true, expires: MESSAGE_RETENTION_DAYS * 24 * 60 * 60 }, readAt: Date,
  }, { bufferCommands: false });
  messageSchema.index({ senderId: 1, clientId: 1 }, { unique: true });
  messageSchema.index({ rideId: 1, sentAt: 1 });
  messageSchema.index({ senderId: 1, sentAt: -1 });
  // A driver's report about the passenger of one of their trips, once per
  // trip. An admin upholds it (action: the penalty given) or dismisses it.
  const reportSchema = new Schema({
    rideId: { type: String, required: true }, reporterId: { type: String, required: true }, passengerId: { type: String, required: true, index: true },
    reason: { type: String, required: true }, details: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'upheld', 'dismissed'], default: 'pending' },
    reviewedBy: String, reviewedAt: Date, penalty: Schema.Types.Mixed,
  }, { timestamps: true, bufferCommands: false });
  reportSchema.index({ rideId: 1, reporterId: 1 }, { unique: true });
  reportSchema.index({ status: 1, createdAt: -1 });
  // A mobile number and email that may not sign up again, from an account
  // disabled on its third offense. phone is stored normalized (+63…).
  const blockedSchema = new Schema({
    phone: { type: String, required: true, unique: true }, email: { type: String, index: true },
    userId: { type: String, required: true }, reason: String,
  }, { timestamps: true, bufferCommands: false });
  // The fares an admin changed in God view (indang-trike-backend/fares.js):
  // one document, "current", with each changed amount by key (data/fares.js
  // TARIPA_PRICES); every other fare is the taripa's. version counts saves.
  const fareSheetSchema = new Schema({
    _id: { type: String, required: true }, prices: { type: Schema.Types.Mixed, default: {} },
    version: { type: Number, default: 0 }, updatedBy: String, updatedByName: String,
  }, { timestamps: true, bufferCommands: false, minimize: false });
  // A photo of a document a driver signed up with (utils/driverDocuments.js),
  // one of each kind per driver, for admins to check before approving them.
  // Kept apart from the user, which the server reads all the time; the image
  // is loaded only when an admin opens it.
  const driverDocumentSchema = new Schema({
    userId: { type: Schema.Types.ObjectId, required: true },
    kind: { type: String, enum: DRIVER_DOCUMENTS, required: true },
    image: { type: Buffer, required: true, select: false },
  }, { timestamps: true, bufferCommands: false });
  driverDocumentSchema.index({ userId: 1, kind: 1 }, { unique: true });
  // A TODA's registered driver: one tricycle (franchise) from the TODA's
  // list (utils/registeredDrivers.js), loaded by
  // scripts/import-registered-drivers.js. The *Key fields are what searches
  // and comparisons use. importBatch is the import that added the entry, so
  // that import can be undone; createdBy/updatedBy say who added or last
  // changed it ({ id: the staff account, or none for an import; name }).
  // linkedUserId is the driver account an admin approved for this franchise
  // (indang-trike-backend/registeredDrivers.js), with when and by whom; an
  // import leaves it as it is.
  const editor = { id: Schema.Types.ObjectId, name: String };
  const registeredDriverSchema = new Schema({
    toda: { type: String, required: true },
    franchiseNo: { type: String, required: true }, franchiseKey: { type: String, required: true },
    bodyNo: { type: String, default: '' }, plate: { type: String, default: '' }, plateKey: { type: String, default: '' },
    driverName: { type: String, required: true }, driverKey: { type: String, required: true },
    operatorName: { type: String, default: '' }, operatorKey: { type: String, default: '' },
    address: { type: String, default: '' }, notes: { type: String, default: '' },
    active: { type: Boolean, default: true },
    importBatch: String, lastImportBatch: String, createdBy: editor, updatedBy: editor,
    linkedUserId: Schema.Types.ObjectId, linkedAt: Date, linkedBy: editor,
  }, { timestamps: true, bufferCommands: false, collection: REGISTERED_DRIVERS_COLLECTION });
  // A franchise number is Indang's, so it is on one TODA's list only.
  registeredDriverSchema.index({ franchiseKey: 1 }, { unique: true });
  registeredDriverSchema.index({ toda: 1, driverKey: 1 });
  registeredDriverSchema.index({ linkedUserId: 1 }, { sparse: true });
  const User = connection.model('User', userSchema);
  const FareSheet = connection.model('FareSheet', fareSheetSchema);
  const DriverDocument = connection.model('DriverDocument', driverDocumentSchema);
  const RegisteredDriver = connection.model('RegisteredDriver', registeredDriverSchema);
  const Report = connection.model('Report', reportSchema);
  const Blocked = connection.model('Blocked', blockedSchema);
  const Session = connection.model('Session', sessionSchema);
  const Ride = connection.model('Ride', rideSchema);
  const EmailCode = connection.model('EmailCode', emailCodeSchema);
  const ResetCode = connection.model('ResetCode', resetCodeSchema);
  const Rating = connection.model('Rating', ratingSchema);
  const Message = connection.model('Message', messageSchema);
  return { User, Session, Ride, Rating, Message, EmailCode, ResetCode, Report, Blocked, FareSheet, DriverDocument, RegisteredDriver };
}

module.exports = { createModels, relaxPhoneIndex };
