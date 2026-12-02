// The Terms of Service and Privacy Policy shown before sign-up and from the
// profile, in both app languages. Each document is a list of sections; a
// section has a heading, paragraphs, and optional bullet points.
//
// Before release: set CONTACT_EMAIL to the inbox that answers privacy and
// account requests.
const CONTACT_EMAIL = '[contact email]';

const TERMS = {
  en: [
    {
      heading: '1. About IndangGO',
      body: [
        'IndangGO is a tricycle booking app for the Municipality of Indang, Cavite, run as a pilot. It connects passengers with tricycle drivers who belong to Indang TODAs (Tricycle Operators and Drivers Associations).',
        'IndangGO is not a transport operator. Rides are provided by the drivers and their TODAs, under their franchises and the rules of the Municipality of Indang.',
        'By creating an account or using the app, you agree to these Terms and to the Privacy Policy. If you do not agree, do not use IndangGO.',
      ],
    },
    {
      heading: '2. Your account',
      bullets: [
        'Give your real name, a mobile number and an email you can open. Each person may have one account.',
        'You must be at least 18 years old, or use the app with the consent of a parent or guardian.',
        'Keep your password private. You are responsible for what is done with your account.',
        'Drivers must hold a valid license, a registered tricycle and plate, and membership in the TODA they choose. A driver account stays pending until a TODA admin approves it.',
      ],
    },
    {
      heading: '3. Booking and riding',
      bullets: [
        'Pickups and bookings work only inside Indang. Drivers pick up only inside their TODA\'s barangays and may drop off anywhere in town.',
        'Fares follow Indang\'s official tricycle fare matrix (taripa), including night rates and extra passengers. The app shows the fare before you book, and you pay the driver in cash at the end of the trip.',
        'Up to the capacity of the tricycle may ride. Book only for trips you will take, and be at the pickup point when the driver arrives.',
        'Cancel in the app as early as you can if your plans change. Repeated no-shows or late cancellations may be reported.',
        'Check the plate and TODA shown in the app before you board.',
      ],
    },
    {
      heading: '4. Rules for everyone',
      bullets: [
        'Treat passengers, drivers and admins with respect. Harassment, threats, discrimination and abusive language are not allowed; offensive words in chat are hidden automatically.',
        'Do not use the app for anything illegal, to carry prohibited items, or to give false locations, names or reports.',
        'Do not misuse the app: no fake bookings, no attempts to break, copy or overload it, and no access to other people\'s accounts.',
        'Drivers must follow traffic laws, drive safely, charge only the fare shown, and not accept rides they cannot complete.',
      ],
    },
    {
      heading: '5. Ratings, reports and penalties',
      body: [
        'After a trip, passengers and drivers may rate each other and report safety problems or misconduct. TODA admins and pilot admins review reports.',
        'Each report an admin upholds counts as one offense: the first brings a 24-hour suspension, the second a 3-day suspension, and the third permanently disables the account. Admins may also suspend or remove a driver from their TODA list, and may remove any account that breaks these Terms.',
      ],
    },
    {
      heading: '6. Location and service',
      body: [
        'IndangGO needs your device\'s location to book, match and guide trips. GPS, mobile data and maps can be inaccurate or unavailable, and a driver may not always be available.',
        'The app is a pilot and is provided "as is". We work to keep it running and accurate but cannot promise that it will always be available, error-free, or that every booking will be matched.',
      ],
    },
    {
      heading: '7. Responsibility',
      body: [
        'Drivers and their TODAs are responsible for the rides they provide. To the extent the law allows, the IndangGO team is not liable for loss, injury or damage arising from a ride, from the conduct of passengers or drivers, or from the app being unavailable or inaccurate.',
        'Nothing in these Terms removes rights you have under Philippine law, including consumer protection laws.',
      ],
    },
    {
      heading: '8. Changes and ending your account',
      body: [
        'We may update these Terms as the pilot develops. For important changes, we will tell you in the app. Using IndangGO after a change means you accept it.',
        'You may stop using IndangGO at any time and ask us to delete your account (see the Privacy Policy). We may suspend or close accounts that break these Terms.',
        'These Terms are governed by the laws of the Republic of the Philippines.',
      ],
    },
    {
      heading: '9. Contact',
      body: [`Questions about these Terms: write to the IndangGO team at ${CONTACT_EMAIL}, or ask your TODA admin.`],
    },
  ],
  fil: [
    {
      heading: '1. Tungkol sa IndangGO',
      body: [
        'Ang IndangGO ay app para mag-book ng tricycle sa Bayan ng Indang, Cavite, na pinapatakbo bilang pilot. Ikinokonekta nito ang mga pasahero sa mga tricycle driver na kasapi ng mga TODA (Tricycle Operators and Drivers Association) ng Indang.',
        'Hindi transport operator ang IndangGO. Ang mga driver at ang kanilang TODA ang nagbibigay ng sakay, sa ilalim ng kanilang prangkisa at ng mga patakaran ng Bayan ng Indang.',
        'Sa paggawa ng account o paggamit ng app, sumasang-ayon ka sa Terms na ito at sa Privacy Policy. Kung hindi ka sang-ayon, huwag gamitin ang IndangGO.',
      ],
    },
    {
      heading: '2. Ang account mo',
      bullets: [
        'Ibigay ang tunay mong pangalan, mobile number, at email na nabubuksan mo. Isang account lang bawat tao.',
        'Dapat ay 18 taong gulang ka na pataas, o gamitin ang app nang may pahintulot ng magulang o guardian.',
        'Huwag ibahagi ang password mo. Ikaw ang mananagot sa anumang ginawa gamit ang account mo.',
        'Ang driver ay dapat may valid na lisensya, rehistradong tricycle at plaka, at kasapi ng TODA na pinili niya. Naka-pending ang driver account hanggang aprubahan ng TODA admin.',
      ],
    },
    {
      heading: '3. Pag-book at pagsakay',
      bullets: [
        'Sa loob lang ng Indang puwedeng magpasundo at mag-book. Sa mga barangay lang ng kanilang TODA nagsusundo ang mga driver, at puwede silang maghatid kahit saan sa bayan.',
        'Sumusunod ang pamasahe sa opisyal na taripa ng tricycle sa Indang, kasama ang singil sa gabi at sa dagdag na pasahero. Ipinapakita ng app ang pamasahe bago ka mag-book, at cash mo itong babayaran sa driver pagkatapos ng biyahe.',
        'Hanggang sa kapasidad ng tricycle ang puwedeng sumakay. Mag-book lang kung sasakay ka talaga, at nasa pickup ka na pagdating ng driver.',
        'Kung magbago ang plano mo, i-cancel agad sa app. Puwedeng i-report ang paulit-ulit na hindi pagsipot o huling pag-cancel.',
        'Tingnan ang plaka at TODA na nasa app bago sumakay.',
      ],
    },
    {
      heading: '4. Mga patakaran para sa lahat',
      bullets: [
        'Igalang ang mga pasahero, driver, at admin. Bawal ang panliligalig, pananakot, diskriminasyon, at bastos na pananalita; awtomatikong itinatago ang masasamang salita sa chat.',
        'Huwag gamitin ang app sa anumang ilegal, sa pagdadala ng ipinagbabawal na gamit, o sa pagbibigay ng maling lokasyon, pangalan, o report.',
        'Huwag abusuhin ang app: bawal ang pekeng booking, ang pagtatangkang sirain, kopyahin, o i-overload ito, at ang pagpasok sa account ng iba.',
        'Dapat sumunod ang mga driver sa batas trapiko, magmaneho nang ligtas, singilin lang ang pamasaheng nasa app, at huwag tumanggap ng sakay na hindi nila matatapos.',
      ],
    },
    {
      heading: '5. Rating, report, at parusa',
      body: [
        'Pagkatapos ng biyahe, puwedeng mag-rate ang pasahero at driver sa isa\'t isa at mag-report ng problema sa kaligtasan o maling asal. Sinusuri ng mga TODA admin at pilot admin ang mga report.',
        'Bawat report na pinagtibay ng admin ay isang paglabag: 24 oras na suspensyon sa una, 3 araw sa ikalawa, at permanenteng pagsasara ng account sa ikatlo. Puwede ring suspendihin o alisin ng admin ang driver sa listahan ng kanilang TODA, at alisin ang anumang account na lumalabag sa Terms na ito.',
      ],
    },
    {
      heading: '6. Lokasyon at serbisyo',
      body: [
        'Kailangan ng IndangGO ang lokasyon ng device mo para mag-book, maghanap ng driver, at gabayan ang biyahe. Puwedeng hindi tumpak o hindi available ang GPS, mobile data, at mapa, at hindi laging may bakanteng driver.',
        'Pilot ang app at ibinibigay ito "as is". Sinisikap naming panatilihin itong gumagana at tama, pero hindi namin maipapangako na lagi itong available, walang mali, o na laging may driver na tatanggap ng booking.',
      ],
    },
    {
      heading: '7. Pananagutan',
      body: [
        'Ang mga driver at ang kanilang TODA ang may pananagutan sa sakay na ibinibigay nila. Hangga\'t pinapayagan ng batas, hindi mananagot ang IndangGO team sa anumang pagkawala, pinsala, o sakuna dahil sa biyahe, sa asal ng pasahero o driver, o sa pagiging hindi available o hindi tumpak ng app.',
        'Walang anuman sa Terms na ito ang nag-aalis ng karapatan mo sa ilalim ng batas ng Pilipinas, kasama ang mga batas para sa proteksyon ng konsyumer.',
      ],
    },
    {
      heading: '8. Mga pagbabago at pagtatapos ng account',
      body: [
        'Puwede naming baguhin ang Terms na ito habang umuunlad ang pilot. Para sa mahahalagang pagbabago, sasabihan ka namin sa app. Ang patuloy na paggamit ng IndangGO ay nangangahulugang tinatanggap mo ang pagbabago.',
        'Puwede kang tumigil sa paggamit ng IndangGO anumang oras at hilinging burahin ang account mo (tingnan ang Privacy Policy). Puwede naming suspendihin o isara ang mga account na lumalabag sa Terms na ito.',
        'Ang Terms na ito ay sakop ng mga batas ng Republika ng Pilipinas.',
      ],
    },
    {
      heading: '9. Makipag-ugnayan',
      body: [`May tanong tungkol sa Terms na ito? Sumulat sa IndangGO team sa ${CONTACT_EMAIL}, o magtanong sa admin ng TODA mo.`],
    },
  ],
};

const PRIVACY = {
  en: [
    {
      heading: '1. Who we are',
      body: [
        'This Privacy Policy explains how the IndangGO team collects, uses, shares and protects your personal information, following the Data Privacy Act of 2012 (Republic Act No. 10173) and the rules of the National Privacy Commission.',
      ],
    },
    {
      heading: '2. What we collect',
      bullets: [
        'Account details: first and last name, mobile number, email, password (stored only as a secure hash), and your role as passenger or driver.',
        'Driver details: plate number, TODA, passenger capacity, and approval status.',
        'Profile picture, if you add one.',
        'Location: your device\'s live GPS position while the app is open, including its accuracy and time. Passengers\' location is used for pickups; drivers\' location also while they are offline for rides.',
        'Trips: pickup and drop-off, route, number of passengers, note to the driver, fare, times, status, and cancellation reasons.',
        'Chat messages between a passenger and driver during a trip.',
        'Ratings, comments and reports you give or receive, offenses and suspensions, and how often offensive words were hidden from your messages.',
        'Technical data: sign-in sessions and the email codes used to verify you, kept only until they expire.',
      ],
    },
    {
      heading: '3. Why we use it',
      bullets: [
        'To create and secure your account and verify your email.',
        'To show fares, match passengers with nearby drivers of the right TODA, and guide and track trips.',
        'To let the passenger and driver of a trip see each other\'s name, photo, rating, plate and TODA, and chat.',
        'For safety: to monitor the pilot service, respond to reports, and enforce the Terms.',
        'To improve the service, for example by checking how trips and the map perform.',
      ],
      after: 'We process your information because you asked us to provide the service (your contract with us), with your consent (such as for location), and for our legitimate interest in keeping riders and drivers safe. We do not sell your personal information or use it for advertising.',
    },
    {
      heading: '4. Who can see it',
      bullets: [
        'Your trip partner: during a trip, the driver sees the passenger\'s name, photo, rating, pickup, drop-off and live location; the passenger sees the driver\'s name, photo, rating, plate, TODA and live location.',
        'Pilot admins and your TODA admin: they can see account details, live locations while the app is open, trips, ratings and reports, to run and keep the pilot safe. They read a trip\'s chat only if someone reports a safety problem on that trip.',
        'Service providers who run the app for us: cloud hosting (Render), the database (MongoDB Atlas), and email delivery for verification codes (Brevo). They process data only to provide their service. Map tiles are loaded from OpenFreeMap, which sees your device\'s internet address but not your account.',
        'Authorities, when the law requires it or to protect someone\'s life or safety.',
      ],
    },
    {
      heading: '5. How long we keep it',
      bullets: [
        'Chat messages are deleted 30 days after they are sent.',
        'Verification and password-reset codes are deleted within a day.',
        'Your account, trip history, ratings and reports are kept while your account is active, and deleted or anonymized after you ask us to delete your account, except what we must keep by law or to resolve an open report.',
      ],
    },
    {
      heading: '6. How we protect it',
      body: [
        'Passwords are stored as hashes, never as plain text. The app talks to our server over an encrypted connection, and only signed-in users and admins can reach their own data. No system is perfectly secure; if a breach affects you, we will tell you and the National Privacy Commission as the law requires.',
      ],
    },
    {
      heading: '7. Your rights',
      body: ['Under the Data Privacy Act you have the right to:'],
      bullets: [
        'be informed of how your data is used;',
        'access the personal data we hold about you;',
        'correct wrong or outdated data (you can edit most of it in your profile);',
        'object to processing, or withdraw consent, such as turning off location permission (booking and driving need it);',
        'ask us to delete or block your data;',
        'get a copy of your data in a common format;',
        'complain to the National Privacy Commission (privacy.gov.ph).',
      ],
      after: `To use these rights, write to ${CONTACT_EMAIL}. We may ask you to confirm your identity first.`,
    },
    {
      heading: '8. Location permission',
      body: [
        'IndangGO uses your location only while the app is open on your screen. You can turn off location permission in your phone\'s settings at any time, but you will not be able to book or receive rides without it.',
      ],
    },
    {
      heading: '9. Children',
      body: [
        'IndangGO is meant for users 18 and older. Younger riders should use it only with a parent or guardian\'s consent. If you believe a child gave us information without consent, contact us and we will delete it.',
      ],
    },
    {
      heading: '10. Changes',
      body: [
        'We will update this policy as the pilot changes. We will tell you in the app about important changes.',
      ],
    },
  ],
  fil: [
    {
      heading: '1. Sino kami',
      body: [
        'Ipinapaliwanag ng Privacy Policy na ito kung paano kinokolekta, ginagamit, ibinabahagi, at pinoprotektahan ng IndangGO team ang personal mong impormasyon, alinsunod sa Data Privacy Act of 2012 (Republic Act No. 10173) at sa mga patakaran ng National Privacy Commission.',
      ],
    },
    {
      heading: '2. Ano ang kinokolekta namin',
      bullets: [
        'Detalye ng account: pangalan at apelyido, mobile number, email, password (naka-hash lang, hindi nababasa), at kung pasahero o driver ka.',
        'Detalye ng driver: plaka, TODA, kapasidad ng pasahero, at status ng pag-apruba.',
        'Profile picture, kung maglalagay ka.',
        'Lokasyon: ang live na GPS ng device mo habang bukas ang app, kasama ang katumpakan at oras nito. Para sa pagsundo ang lokasyon ng pasahero; ang sa driver, pati habang offline siya sa mga sakay.',
        'Mga biyahe: pickup at drop-off, ruta, bilang ng pasahero, note sa driver, pamasahe, oras, status, at dahilan ng pag-cancel.',
        'Mga mensahe sa chat ng pasahero at driver habang may biyahe.',
        'Mga rating, komento, at report na ibinigay o natanggap mo, mga paglabag at suspensyon, at kung ilang beses itinago ang masasamang salita sa mga mensahe mo.',
        'Teknikal na datos: mga sign-in session at mga email code na pang-verify, na itinatago lang hanggang mag-expire.',
      ],
    },
    {
      heading: '3. Bakit namin ito ginagamit',
      bullets: [
        'Para gawin at protektahan ang account mo at i-verify ang email mo.',
        'Para ipakita ang pamasahe, ihanap ang pasahero ng malapit na driver ng tamang TODA, at gabayan at subaybayan ang biyahe.',
        'Para makita ng pasahero at driver ang pangalan, larawan, rating, plaka, at TODA ng isa\'t isa, at makapag-chat.',
        'Para sa kaligtasan: bantayan ang pilot na serbisyo, tugunan ang mga report, at ipatupad ang Terms.',
        'Para pagandahin ang serbisyo, halimbawa sa pagsuri kung paano gumagana ang mga biyahe at ang mapa.',
      ],
      after: 'Pinoproseso namin ang impormasyon mo dahil hiniling mo ang serbisyo (ang kasunduan natin), dahil pumayag ka (gaya ng sa lokasyon), at para sa lehitimong layunin naming panatilihing ligtas ang mga pasahero at driver. Hindi namin ibinebenta ang personal mong impormasyon at hindi ito ginagamit sa advertising.',
    },
    {
      heading: '4. Sino ang nakakakita nito',
      bullets: [
        'Ang kasama mo sa biyahe: habang may biyahe, nakikita ng driver ang pangalan, larawan, rating, pickup, drop-off, at live na lokasyon ng pasahero; nakikita ng pasahero ang pangalan, larawan, rating, plaka, TODA, at live na lokasyon ng driver.',
        'Mga pilot admin at ang admin ng TODA mo: nakikita nila ang detalye ng account, live na lokasyon habang bukas ang app, mga biyahe, rating, at report, para patakbuhin at panatilihing ligtas ang pilot. Binabasa lang nila ang chat ng isang biyahe kung may mag-report ng problema sa kaligtasan doon.',
        'Mga service provider na nagpapatakbo ng app para sa amin: cloud hosting (Render), database (MongoDB Atlas), at pagpapadala ng email para sa verification code (Brevo). Pinoproseso lang nila ang datos para maibigay ang serbisyo nila. Ang mapa ay kinukuha sa OpenFreeMap, na nakakakita ng internet address ng device mo pero hindi ng account mo.',
        'Mga awtoridad, kapag hinihingi ng batas o para protektahan ang buhay o kaligtasan ng isang tao.',
      ],
    },
    {
      heading: '5. Gaano katagal namin ito itinatago',
      bullets: [
        'Binubura ang mga mensahe sa chat 30 araw matapos ipadala.',
        'Binubura sa loob ng isang araw ang mga verification at password-reset code.',
        'Itinatago ang account mo, kasaysayan ng biyahe, rating, at report habang aktibo ang account mo, at binubura o ginagawang anonymous kapag hiniling mong burahin ang account mo, maliban sa kailangang itago ayon sa batas o para tapusin ang bukas na report.',
      ],
    },
    {
      heading: '6. Paano namin ito pinoprotektahan',
      body: [
        'Naka-hash ang mga password at hindi kailanman nakatago bilang plain text. Naka-encrypt ang koneksyon ng app sa server namin, at ang naka-sign in na user at admin lang ang nakakakita ng sarili nilang datos. Walang sistemang ganap na ligtas; kung may breach na makakaapekto sa iyo, sasabihan ka namin at ang National Privacy Commission ayon sa batas.',
      ],
    },
    {
      heading: '7. Ang mga karapatan mo',
      body: ['Sa ilalim ng Data Privacy Act, may karapatan kang:'],
      bullets: [
        'malaman kung paano ginagamit ang datos mo;',
        'makita ang personal na datos mo na hawak namin;',
        'itama ang mali o lumang datos (karamihan ay mababago mo sa profile mo);',
        'tumutol sa pagproseso o bawiin ang pahintulot, gaya ng pag-off ng location permission (kailangan ito sa pag-book at pagmamaneho);',
        'hilinging burahin o i-block ang datos mo;',
        'makakuha ng kopya ng datos mo sa karaniwang format;',
        'magreklamo sa National Privacy Commission (privacy.gov.ph).',
      ],
      after: `Para gamitin ang mga karapatang ito, sumulat sa ${CONTACT_EMAIL}. Puwede muna naming hingin na patunayan mo kung sino ka.`,
    },
    {
      heading: '8. Pahintulot sa lokasyon',
      body: [
        'Ginagamit lang ng IndangGO ang lokasyon mo habang bukas ang app sa screen mo. Puwede mong i-off ang location permission sa settings ng phone mo anumang oras, pero hindi ka makakapag-book o makakatanggap ng sakay kung wala ito.',
      ],
    },
    {
      heading: '9. Mga bata',
      body: [
        'Para sa 18 taong gulang pataas ang IndangGO. Ang mas bata ay dapat gumamit lang nito nang may pahintulot ng magulang o guardian. Kung sa tingin mo ay may batang nagbigay ng impormasyon nang walang pahintulot, makipag-ugnayan sa amin at buburahin namin ito.',
      ],
    },
    {
      heading: '10. Mga pagbabago',
      body: [
        'Babaguhin namin ang patakarang ito habang nagbabago ang pilot. Sasabihan ka namin sa app tungkol sa mahahalagang pagbabago.',
      ],
    },
  ],
};

const DOCUMENTS = { terms: TERMS, privacy: PRIVACY };

// The sections of `doc` ('terms' or 'privacy') in `language`, English when the
// language has no copy.
function legalSections(doc, language) {
  const document = DOCUMENTS[doc];
  if (!document) return [];
  return document[language] ?? document.en;
}

module.exports = { CONTACT_EMAIL, legalSections };
