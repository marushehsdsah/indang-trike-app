// =============================================================
// components/RegisteredCheck.js
// -------------------------------------------------------------
// "TODA List Check" on Driver Review: how the driver compares
// with their TODA's list of registered drivers, as the API found
// it (driver.registered, indang-trike-backend/registeredDrivers.js).
// The entry with their franchise (MTOP) number, and whether its
// TODA, driver's name and plate match what they signed up with;
// or, when their franchise number is not on the list, the
// entries that may be theirs. It is a guide only: the admin
// still decides.
//
// LISTED below is the one-line version, for Account Approval.
//
// HOW TO EDIT:
// - The wording of each result lives in STATUS (the card) and
//   LISTED (the list), by the API's status.
// =============================================================

import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../theme/colors';
import formatDate from '../formatDate';

const GREEN = colors.statusOngoing, ORANGE = colors.statusPending, RED = colors.statusCancelled, GREY = colors.textSecondary;

// Account Approval's line under a pending driver, by status.
export const LISTED = {
  match: { icon: 'checkmark-circle', color: GREEN, label: 'On the TODA list' },
  check: { icon: 'alert-circle', color: ORANGE, label: 'On the TODA list: check details' },
  otherToda: { icon: 'alert-circle', color: ORANGE, label: 'On another TODA’s list' },
  notListed: { icon: 'close-circle', color: RED, label: 'Not on the TODA list' },
  noFranchise: { icon: 'help-circle', color: GREY, label: 'No franchise number' },
  noList: { icon: 'list-outline', color: GREY, label: 'No TODA list to check' },
};

// What differs, in a sentence each, for an entry that was found.
function differences({ checks, entry, linked, toda }) {
  const found = [];
  if (checks.toda === 'differs') found.push(`It’s on ${entry.toda}’s list, not ${toda || 'their TODA'}’s.`);
  if (checks.name === 'close') found.push('The name is close to the one on the list, not the same.');
  if (checks.name === 'differs') found.push('The name differs from the one on the list.');
  if (checks.plate === 'differs') found.push('The plate differs from the one on the list.');
  if (checks.plate === 'none') found.push('The list has no plate to compare.');
  if (linked && !linked.self) found.push('Another account is already linked to this franchise.');
  return found.join(' ');
}

// The card's heading and line, by status.
const STATUS = {
  match: (result) => ({ ...LISTED.match, title: `On ${result.entry.toda}’s list`,
    detail: `Franchise ${result.entry.franchiseNo}: the TODA, name and plate match what they signed up with.` }),
  check: (result) => ({ ...LISTED.check, title: 'On the list, but check the details', detail: differences(result) }),
  otherToda: (result) => ({ ...LISTED.otherToda, title: `On ${result.listedToda}’s list, not ${result.toda}’s`,
    detail: `Franchise ${result.franchiseNo} is on another TODA’s list. Ask the driver which TODA they belong to.` }),
  notListed: (result) => ({ ...LISTED.notListed, title: `Not on ${result.toda}’s list`,
    detail: `No entry has franchise ${result.franchiseNo}.${result.candidates.length ? ' The entries below may be theirs.' : ''}` }),
  noFranchise: (result) => ({ ...LISTED.noFranchise, title: 'No franchise number',
    detail: `This driver signed up before the app asked for one.${result.candidates.length ? ' The entries below may be theirs.' : ''}` }),
  noList: (result) => ({ ...LISTED.noList, title: result.toda ? `${result.toda}’s list isn’t loaded yet` : 'No TODA list to check',
    detail: result.toda ? 'There’s nothing to compare with until the list is added.' : 'Their TODA isn’t one of Indang’s TODAs.' }),
};

// A compared field's mark: the same, close, different, or nothing to compare.
const MARKS = {
  match: { icon: 'checkmark-circle', color: GREEN, label: 'Matches' },
  close: { icon: 'alert-circle', color: ORANGE, label: 'Close' },
  differs: { icon: 'close-circle', color: RED, label: 'Differs' },
  none: { icon: 'remove-circle-outline', color: GREY, label: 'Nothing to compare' },
};

// Why an entry may be the driver's, for one found without their franchise number.
function candidateReason({ name, plate }) {
  const sameName = name === 'match' ? 'same name' : name === 'close' ? 'similar name' : '';
  const reason = [plate === 'match' ? 'same plate' : '', sameName].filter(Boolean).join(' and ');
  return reason.charAt(0).toUpperCase() + reason.slice(1);
}

function Compared({ label, listed, signedUp, mark }) {
  const shown = MARKS[mark] || MARKS.none;
  return (
    <View style={styles.row} accessibilityLabel={`${label}: ${listed || 'none'} on the list. ${shown.label}.`}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValues}>
        <Text style={styles.rowValue} selectable>{listed || 'None on the list'}</Text>
        {mark !== 'match' && signedUp ? <Text style={styles.signedUp} selectable>Signed up: {signedUp}</Text> : null}
      </View>
      <Ionicons name={shown.icon} size={18} color={shown.color} />
    </View>
  );
}

function Detail({ label, value }) {
  if (!value) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, styles.detailValue]} selectable>{value}</Text>
    </View>
  );
}

// result: driver.registered; driver: what they signed up with (name, toda, plate).
export default function RegisteredCheck({ result, driver }) {
  const status = STATUS[result?.status];
  if (!status) return null;
  const shown = status(result), { entry, checks, linked, candidates = [] } = result;
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>TODA List Check</Text>

      <View style={styles.result} accessibilityRole="summary">
        <Ionicons name={shown.icon} size={22} color={shown.color} />
        <View style={styles.resultText}>
          <Text style={[styles.resultTitle, { color: shown.color }]}>{shown.title}</Text>
          {shown.detail ? <Text style={styles.resultDetail}>{shown.detail}</Text> : null}
        </View>
      </View>

      {/* ---- The entry with their franchise number, compared ---- */}
      {entry && checks && (
        <View style={styles.entry}>
          <Compared label="TODA" listed={entry.toda} signedUp={driver.toda} mark={checks.toda} />
          <Compared label="Driver" listed={entry.driverName} signedUp={driver.name} mark={checks.name} />
          <Compared label="Plate" listed={entry.plate} signedUp={driver.plate} mark={checks.plate} />
          <Detail label="Franchise no." value={entry.franchiseNo} />
          <Detail label="Body no." value={entry.bodyNo} />
          <Detail label="Operator" value={entry.operatorName} />
          <Detail label="Address" value={entry.address} />
          <Detail label="Notes" value={entry.notes} />
        </View>
      )}

      {linked && !linked.self && (
        <View style={styles.warning}>
          <Ionicons name="warning-outline" size={18} color={RED} />
          <Text style={styles.warningText}>
            Franchise {entry.franchiseNo} is already linked to {linked.name} ({linked.id}), {String(linked.approval).toLowerCase()}. One tricycle can’t have two driver accounts.
          </Text>
        </View>
      )}
      {linked?.self && (
        <Text style={styles.linkedText}>
          Linked to this account{linked.at ? ` on ${formatDate(linked.at)}` : ''}, when they were approved.
        </Text>
      )}

      {/* ---- Entries that may be theirs, when their franchise number isn't on the list ---- */}
      {candidates.length > 0 && (
        <View style={styles.candidates}>
          <Text style={styles.candidatesTitle}>Possible matches on {result.toda}’s list</Text>
          {candidates.map((candidate) => (
            <View key={candidate.key} style={styles.candidate}>
              <View style={styles.candidateText}>
                <Text style={styles.candidateName} selectable>{candidate.driverName}</Text>
                <Text style={styles.candidateDetail} selectable>
                  {[`Franchise ${candidate.franchiseNo}`, candidate.plate && `Plate ${candidate.plate}`].filter(Boolean).join(' · ')}
                </Text>
              </View>
              <Text style={styles.candidateReason}>{candidateReason(candidate.checks)}</Text>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.hint}>A guide only: you decide. Compare the document photos too.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    marginTop: 14,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 10,
  },
  result: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
  },
  resultText: {
    flex: 1,
  },
  resultTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  resultDetail: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.textSecondary,
    marginTop: 2,
  },
  entry: {
    marginTop: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  rowLabel: {
    width: 86,
    fontSize: 13,
    color: colors.textSecondary,
  },
  rowValues: {
    flex: 1,
  },
  rowValue: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  detailValue: {
    flex: 1,
  },
  signedUp: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  warning: {
    flexDirection: 'row',
    gap: 8,
    backgroundColor: colors.statusCancelledSoft,
    borderRadius: 12,
    padding: 12,
    marginTop: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.textPrimary,
  },
  linkedText: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 10,
  },
  candidates: {
    marginTop: 12,
  },
  candidatesTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  candidate: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  candidateText: {
    flex: 1,
  },
  candidateName: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
  },
  candidateDetail: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 2,
  },
  candidateReason: {
    fontSize: 11,
    fontWeight: '600',
    color: ORANGE,
  },
  hint: {
    fontSize: 11,
    color: colors.textSecondary,
    marginTop: 12,
  },
});
