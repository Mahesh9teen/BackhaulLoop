export interface PageHelp {
  /** Route prefix this guide applies to. The longest matching prefix wins. */
  path: string;
  title: string;
  summary: string;
  steps: string[];
  tips: string[];
  /** Whether the page needs an account; the simulator, studio, planner and ROI pages work as a guest. */
  needsAccount: boolean;
}

export interface Faq { id: string; question: string; answer: string }
export interface GlossaryTerm { term: string; meaning: string }
export interface Guideline { id: string; title: string; rules: string[] }
export interface Shortcut { keys: string; action: string }

export const PAGE_HELP: readonly PageHelp[] = [
  {
    path: "/dashboard/simulator", title: "Live simulator", needsAccount: false,
    summary: "A zero-login demo: five neighbourhood businesses each have an empty return trip. Run the match to see them pooled into loops.",
    steps: ["Press Run Cooperative Match and watch the red dashed empty legs become green loops.", "Switch between Rival, Sender and Driver view to see what each party is allowed to know.", "Read the live totals for money saved, empty km put to work and CO₂ avoided."],
    tips: ["The numbers use illustrative assumptions, not market quotes.", "Rivals only ever see zone labels; exact addresses unlock after both sides accept."],
  },
  {
    path: "/dashboard/studio", title: "Route studio", needsAccount: false,
    summary: "A pan-and-zoom canvas for drawing a return route and dropping pickup and drop-off pins, with a live corridor check.",
    steps: ["Draw the route your van already drives home.", "Drop a pickup pin and a drop-off pin.", "The corridor check tells you whether both pins sit inside the detour limit and in driving order."],
    tips: ["Drag to pan and scroll or pinch to zoom.", "The drop-off must come after the pickup along the road, otherwise the van would backtrack."],
  },
  {
    path: "/dashboard/planner", title: "Feasibility planner", needsAccount: false,
    summary: "Estimates pickup and delivery timing, waiting and handling costs, and the net value for sender, driver and platform.",
    steps: ["Enter the route length, speed, departure and delivery window.", "Check the timing estimate and any rejection reasons.", "Adjust handling or waiting assumptions until the net value is positive for everyone."],
    tips: ["It is an estimate from the drawn route and average speed; it ignores traffic and other pooled stops."],
  },
  {
    path: "/dashboard/roi", title: "ROI calculator", needsAccount: false,
    summary: "Models what one loop is worth to a sender, a driver and the platform, including the platform fee and how it is split.",
    steps: ["Move the sliders for businesses, deliveries and return trips.", "Set the share of deliveries that find a loop.", "Compare the charts for match rate and fee rate sensitivity."],
    tips: ["The match rate is the most uncertain input; measure it in a pilot before relying on it."],
  },
  {
    path: "/dashboard/validation", title: "Problem validation", needsAccount: true,
    summary: "A private workspace for interview, pilot and repeat-use experiments with pre-set pass/fail gates.",
    steps: ["Create an experiment and fix its gate before collecting evidence.", "Log interviews or pilot outcomes as you collect them.", "Read the evidence strength and uncertainty before drawing a conclusion."],
    tips: ["Records are manually entered and private to your account; they are not verified customer evidence."],
  },
  {
    path: "/dashboard/fleet", title: "Fleet DNA", needsAccount: true,
    summary: "Your business profile and vehicle: capacity, temperature range and what it can safely carry.",
    steps: ["Check your contact details at the top, and verify your mobile number if it is not yet verified.", "Fill in your business name, vehicle capacity and temperature capability.", "Save. Matching uses this profile to block unsafe cargo pairings.", "Optionally join or create a private cooperative further down the page."],
    tips: ["Be accurate: an ambient van will never be matched with cargo that needs 4 °C."],
  },
  {
    path: "/dashboard/routes", title: "Return trips", needsAccount: true,
    summary: "Post the empty return trip your driver is already making so neighbours can fill the space.",
    steps: ["Draw or choose the route and set departure time, capacity and maximum detour.", "Watch the corridor radar for waiting deliveries that fit.", "Post the trip. Matching deliveries are proposed to you."],
    tips: ["A smaller detour limit means fewer but better-fitting matches.", "Save routes you drive often so you can repost them in one click."],
  },
  {
    path: "/dashboard/deliveries", title: "Deliveries", needsAccount: true,
    summary: "Post something that needs delivering and see which return trips can carry it.",
    steps: ["Describe the cargo, weight, handling needs and delivery window.", "Check the feasibility preview, then post the request.", "Review the proposals and accept the one you prefer."],
    tips: ["Add handling notes in your own language; the driver sees them translated.", "The AI cargo copilot is advisory only and runs after an explicit click."],
  },
  {
    path: "/dashboard/loops", title: "My loops", needsAccount: true,
    summary: "Every proposal and accepted loop you are part of, from first match to completed delivery.",
    steps: ["Open a proposal and press Accept Loop.", "When both sides have accepted, the exact addresses unlock.", "Follow the live tracker: a moving van, an ETA and a progress bar once the driver shares GPS.", "Complete pickup and delivery with photos; the Timeline records when each stage happened and how long it took."],
    tips: ["You can cancel a loop before pickup to release the reserved capacity.", "Share a tracking link with the recipient if you want them to follow progress; they get a live ETA and can ask for an alert when the driver is close.", "The ETA is an estimate from straight-line distance, not live traffic."],
  },
  {
    path: "/dashboard/run-sheet", title: "Run sheet", needsAccount: true,
    summary: "The driver's list of accepted pickups and drop-offs in route order, with per-stop evidence.",
    steps: ["Open it before you leave and check the stop order.", "At each stop, complete the handling checklist and upload the photo.", "Optionally share live GPS once for the whole trip."],
    tips: ["Delivery needs the recipient's code; after five wrong attempts it locks until a replacement is issued.", "GPS is device-reported and optional."],
  },
  {
    path: "/dashboard/operations", title: "Operations", needsAccount: true,
    summary: "A live view of your deliveries: handoff milestones, active and completed filters, and overdue exceptions.",
    steps: ["Filter to active deliveries.", "Open any overdue item to see what is blocking it.", "Resolve or note the exception so the whole team sees it."],
    tips: ["The data refreshes about every 30 seconds; it is not GPS tracking."],
  },
  {
    path: "/dashboard/ledger", title: "Savings ledger", needsAccount: true,
    summary: "Your monthly record of money saved, empty kilometres used and CO₂ avoided from completed loops.",
    steps: ["Read the table: one row per month with saved, earned, empty km, CO₂ and loops.", "Use Share your impact to copy a summary or download it as an image.", "Use Statements for a formal monthly document."],
    tips: ["Rows are written only by the database after a loop closes, never by the browser."],
  },
  {
    path: "/dashboard/statements", title: "Statements", needsAccount: true,
    summary: "Monthly B2B statements that show the platform fee and are immutable once issued.",
    steps: ["Choose a month and issue the statement.", "Export it as CSV, or print it to PDF."],
    tips: ["Issued statements cannot be edited, so check the ledger first."],
  },
  {
    path: "/dashboard/developers", title: "Developers", needsAccount: true,
    summary: "Read your own data with an API key, or receive a signed event at your address whenever a loop changes.",
    steps: ["Create an API key and copy it: it is shown only once.", "Call the read-only API with Authorization: Bearer <key>.", "Or add a webhook URL, copy its signing secret, and verify each event's signature.", "Press Send test event to check your endpoint end to end."],
    tips: ["Keys can only read; they can never post, accept or cancel anything.", "Webhook payloads hold zone labels, weights, roles and timings, never addresses or notes.", "Revoke a key or turn off a webhook any time; a lost secret means making a new one."],
  },
  {
    path: "/dashboard/analytics", title: "Analytics", needsAccount: true,
    summary: "Your own delivery performance and the neighbourhood's busiest corridors.",
    steps: ["Check the headline numbers: loops delivered, kilograms moved, money and follow-through.", "Read your busiest corridors and the days you deliver on.", "See how long pickup and delivery usually take, and how often you land on plan."],
    tips: ["Everything is computed from your own loops; other businesses are never named.", "Network corridors appear only when at least 3 loops and 3 different businesses took part.", "Follow-through is the share of your finished loops that you did not cancel."],
  },
  {
    path: "/dashboard/schedules", title: "Recurring schedules", needsAccount: true,
    summary: "Post the same return trip or delivery automatically on the days you choose, from a saved template.",
    steps: ["Save a trip (Return trips) or a delivery (Deliveries) as a template first.", "Choose the template, the days, the time and your time zone.", "Create it: the next 7 days post at once, then every night.", "Pause, resume or delete a schedule any time; Run now posts anything missing."],
    tips: ["One post per schedule per day: running it again never duplicates.", "Deleting a template removes the schedules that use it.", "You can keep up to 10 schedules."],
  },
  {
    path: "/dashboard/receipt", title: "Delivery receipt", needsAccount: true,
    summary: "A printable proof of one finished delivery: stage times, recorded evidence and the agreed amounts.",
    steps: ["Open it from a delivered loop in My loops (Delivery receipt).", "Check the times, evidence and amounts.", "Press Print / save as PDF, or Copy as text for your accounts."],
    tips: ["It shows the agreed loop price, not a payment confirmation, and is not a tax invoice.", "Only the two businesses in the loop can open it."],
  },
  {
    path: "/dashboard/privacy", title: "Privacy & data", needsAccount: true,
    summary: "Download everything we hold about you, see and end your sign-in sessions, or permanently delete your account.",
    steps: ["Press Download my data for a JSON copy of your own records.", "Check Where you are signed in and end any session you do not recognise.", "To leave, choose Delete my account and type DELETE."],
    tips: ["Deletion cannot be undone and is refused while a confirmed loop is in progress; cancel or finish it first.", "Finished deliveries other businesses rely on stay, without your notes or exact addresses, under a closed account."],
  },
  {
    path: "/dashboard/notifications", title: "Notifications", needsAccount: true,
    summary: "Choose how you hear about new proposals and delivery milestones: in the app, by email, or by browser push.",
    steps: ["Turn channels on or off.", "Allow browser notifications if you want push alerts."],
    tips: ["Push needs HTTPS and a supporting browser; on iOS add the app to your home screen first.", "Email only reaches verified addresses until the sender domain leaves the SES sandbox."],
  },
  {
    path: "/dashboard/judges", title: "For judges", needsAccount: false,
    summary: "A two-minute tour of the app, where each hackathon scoring criterion shows up, and the evidence for every submission requirement.",
    steps: ["Follow the two-minute tour, starting with the simulator.", "Read where each scoring criterion is demonstrated.", "Check the requirements table; anything not yet linked is marked Pending."],
    tips: ["Nothing on the tour needs an account.", "Savings and CO₂ are labelled estimates, and the page says no customer results exist yet."],
  },
  {
    path: "/dashboard/case-study", title: "Case study", needsAccount: false,
    summary: "One demo business's day before and after BackhaulLoop, with every number read from the matching engine.",
    steps: ["Pick a business from the list.", "Compare Before with With BackhaulLoop.", "Read what the numbers do not prove."],
    tips: ["These are seeded demo businesses, not customers.", "The weekly figure assumes the same run on five workdays; it is an assumption."],
  },
  {
    path: "/dashboard/about", title: "Under the hood", needsAccount: false,
    summary: "The AWS services behind the app, what each does and costs, which are working right now, and the design decisions.",
    steps: ["Read the architecture diagram.", "Scan the services table; the last column is live.", "Open Reliability for the full checks."],
    tips: ["Costs are expectations from published free-tier limits, not an invoice.", "Pieces marked Built, not deployed are tested but not switched on."],
  },
  {
    path: "/dashboard/status", title: "Reliability", needsAccount: false,
    summary: "Whether the database, storage, translation, AI advice and nightly job are answering, and what the app does when one is not.",
    steps: ["Read the overall status.", "Press Check again to re-test.", "Read how each result was established."],
    tips: ["Some checks are live requests; others only confirm configuration. Each row says which.", "If the status cannot be fetched it says Status unknown, never that everything is fine."],
  },
  {
    path: "/dashboard/help", title: "Help center", needsAccount: false,
    summary: "Guides for every page, rules of the road, FAQs and a glossary.",
    steps: ["Search, or browse by page.", "Open any guide to see its steps and tips."],
    tips: ["Press ? anywhere in the app to open help for the page you are on."],
  },
  {
    path: "/dashboard", title: "Overview", needsAccount: false,
    summary: "Charts and totals for loops, savings and kilometres, with a filterable loop table and live system status.",
    steps: ["Follow the Getting started checklist; it ticks itself off from your real activity.", "Check Live deliveries for where each driver is and the time to drop.", "Pick a metric for the charts.", "Filter the loops table.", "Open the simulator or your return trips to start."],
    tips: ["Without an account you see demo data; sign in to see your own."],
  },
  {
    path: "/account", title: "Sign in / sign up", needsAccount: false,
    summary: "Sign in or create an account with your email: we send a 6-digit code, then ask for a few details and confirm your mobile number.",
    steps: ["Enter your email and the 6-digit code we email you. There is no password to remember.", "New here? Add your name, business name and mobile number, and agree to the terms and privacy notice.", "Confirm your mobile number with the code we text you (when texting is available).", "Complete Fleet DNA, then post a return trip or a delivery."],
    tips: ["You can explore the simulator, studio, planner and ROI calculator without an account.", "Older accounts created with a password can still sign in with it.", "Your number can be verified later from Fleet DNA."],
  },
];

export const GETTING_STARTED: ReadonlyArray<{ role: string; blurb: string; steps: Array<{ label: string; href: string }> }> = [
  {
    role: "I have a van going home",
    blurb: "Fill your empty return trip with a neighbour's delivery and earn from space you already pay for.",
    steps: [
      { label: "Create an account", href: "/account" },
      { label: "Describe your vehicle in Fleet DNA", href: "/dashboard/fleet" },
      { label: "Post your return trip", href: "/dashboard/routes" },
      { label: "Accept a proposed loop", href: "/dashboard/loops" },
      { label: "Follow your run sheet", href: "/dashboard/run-sheet" },
    ],
  },
  {
    role: "I need something delivered",
    blurb: "Send goods along a route that is already heading your way, with cargo-safety checks and address privacy.",
    steps: [
      { label: "Create an account", href: "/account" },
      { label: "Post your delivery", href: "/dashboard/deliveries" },
      { label: "Review proposals and accept one", href: "/dashboard/loops" },
      { label: "Hand over with photos and a checklist", href: "/dashboard/loops" },
      { label: "Check the savings ledger", href: "/dashboard/ledger" },
    ],
  },
  {
    role: "I just want to look around",
    blurb: "No account needed. See how matching, privacy and the economics work.",
    steps: [
      { label: "Run the live simulator", href: "/dashboard/simulator" },
      { label: "Draw a route in the studio", href: "/dashboard/studio" },
      { label: "Test timing in the feasibility planner", href: "/dashboard/planner" },
      { label: "Model the economics", href: "/dashboard/roi" },
    ],
  },
];

export const GUIDELINES: readonly Guideline[] = [
  {
    id: "privacy", title: "Privacy rules",
    rules: [
      "Rivals only see zone labels, weights and rounded prices.",
      "Exact addresses unlock only after both sides press Accept Loop.",
      "Recipient tracking links show a destination area, not the exact address, expire after 72 hours and can be revoked at any time.",
      "Never paste customer personal details into handling notes.",
    ],
  },
  {
    id: "cargo", title: "Cargo safety",
    rules: [
      "Describe temperature and odour needs honestly; hard rules block unsafe pairings such as fish next to flowers.",
      "Do not offer anything illegal, hazardous or regulated for carriage.",
      "AI cargo and photo checks are advisory; the people at the handoff make the final call.",
      "Photograph the load at pickup and at delivery.",
    ],
  },
  {
    id: "handoff", title: "Handoff etiquette",
    rules: [
      "Arrive inside the agreed window and tell the other party early if you will be late.",
      "Complete the handling checklist before leaving the pickup.",
      "Keep the recipient's code private until the goods are handed over.",
      "Cancel before pickup, not after, so capacity is released for others.",
    ],
  },
  {
    id: "accuracy", title: "Be accurate",
    rules: [
      "Enter real capacity, weights and times; matches are only as good as your inputs.",
      "Savings and CO₂ figures are estimates from illustrative assumptions, not guaranteed outcomes.",
      "BackhaulLoop connects businesses; it is not a carrier and does not provide insurance.",
    ],
  },
];

export const FAQ: readonly Faq[] = [
  { id: "need-account", question: "Do I need an account to try it?", answer: "No. The simulator, route studio, feasibility planner and ROI calculator work without signing in. You need an account to post real routes and deliveries." },
  { id: "who-sees-address", question: "Who can see my exact address?", answer: "Only the other party in a loop, and only after both of you have accepted it. Everyone else sees zone labels." },
  { id: "email-code", question: "How do I sign in? I have no password.", answer: "Enter your email and we send a 6-digit code. Type it in and you are signed in; the first time, your account is created once the code is confirmed. Codes are single-use and expire, and you can ask for a new one after a minute. Accounts made earlier with a password can still use “Use your password”." },
  { id: "phone-code", question: "Why is my mobile number marked not verified?", answer: "We text a 6-digit code to confirm the number is yours. If texting is not switched on for this deployment, or you skipped the step, the number is saved but stays unverified. Open Fleet DNA and choose Verify my number whenever texting is available. Codes last 10 minutes, allow five wrong tries and can be requested up to five times an hour." },
  { id: "who-sees-contact", question: "Who can see my name, email and mobile number?", answer: "Only you. Other businesses never see them: rivals see zone labels, weights and rounded prices, and a counterparty sees only what a loop needs. Read the terms and privacy notice for what is collected and why." },
  { id: "welcome-email", question: "Will I get a welcome email, and a notice when I sign in?", answer: "Yes, once emails are switched on for this deployment: a thank-you email after you create your account, and a short notice after each sign-in with the time and device so you can spot anyone else. If a sign-in was not you, open Privacy & data and choose Sign out everywhere. Sign-in code emails always come from the sign-in service and are separate; the Reliability page shows whether welcome and sign-in emails are on." },
  { id: "ratings", question: "How do ratings and trust work?", answer: "After a delivery each side can rate the other once within 14 days: 1 to 5 stars, up to four tags and an optional short comment. Before you accept a proposal you see the other business's facts (loops completed, an average only from 3 ratings, recurring good tags, how many loops they cancelled) with no name. Nobody gets an invented score." },
  { id: "loop-chat", question: "Can I message the other business?", answer: "Yes, once both sides have accepted a loop. Open the loop in My loops and choose Chat. Only the two businesses can read it; it closes 7 days after delivery and history stays readable. Never share passwords or codes." },
  { id: "recurring", question: "Can trips and deliveries repeat by themselves?", answer: "Yes. Save a trip or delivery as a template, then create a schedule on Schedules: pick the days, the time and your time zone. The next 7 days post at once and then every night; each day posts only once however often it runs. Pause, resume or delete any time." },
  { id: "api-webhooks", question: "How do I connect BackhaulLoop to my own tools?", answer: "Developers lets you create read-only API keys (shown once, stored only as a hash) and add webhooks that receive signed events when a loop changes. Keys can never post, accept or cancel anything, and payloads never include addresses or notes." },
  { id: "language", question: "Is there a Spanish version?", answer: "Yes. Use the language picker in the top bar (or on the sign-in page). Spanish covers navigation, sign-in, Privacy & data and the main account screens; anything not yet translated stays in English. Your choice is saved in this browser." },
  { id: "delete-account", question: "How do I delete my account, and what happens to my data?", answer: "Open Privacy & data and choose Delete my account, then type DELETE. Your contact details, notifications, templates, ledger, statements and photos are deleted; open requests and trips disappear and proposed loops are cancelled, with the other business told. Finished deliveries other businesses rely on stay without your notes or exact addresses, under a closed account. It is refused while a confirmed loop is in progress, and it cannot be undone." },
  { id: "export-data", question: "Can I download my data?", answer: "Yes. Privacy & data has a Download my data button that gives you one JSON file with your profile, contact details, trips, deliveries, ledger, statements and notifications. It never includes other businesses' names, numbers, notes or photos." },
  { id: "sessions", question: "How do I sign out of other devices?", answer: "Privacy & data lists every active sign-in with its device and last activity. End a single session, sign out of all the others, or sign out everywhere." },
  { id: "change-phone", question: "Can I change my mobile number?", answer: "Yes, from Fleet DNA. A new number starts unverified and needs a new code. A number already verified by another account cannot be claimed." },
  { id: "no-matches", question: "Why do I have no matches?", answer: "A delivery matches only if both its pickup and drop-off are inside the driver's detour limit, the drop-off comes after the pickup along the road, the cargo is compatible with the van, and the timing and capacity work. Try a larger detour limit, a wider time window, or check the feasibility planner for the exact rejection reason." },
  { id: "unsafe-cargo", question: "Why was a match blocked for safety?", answer: "Hard cargo rules stop unsafe pairings, for example cargo needing 4 °C in an ambient van, or strong-smelling cargo beside delicate flowers. These cannot be overridden." },
  { id: "cancel", question: "Can I cancel a loop?", answer: "Yes, before pickup. Cancelling releases the reserved capacity so another delivery can use it." },
  { id: "photos", question: "How do photos work?", answer: "Photos go straight to private storage using a short-lived upload link. Only the two parties in the loop can read them." },
  { id: "translation", question: "Are handling notes translated?", answer: "Yes, for signed-in users via Amazon Translate. Guests and any failure fall back to an offline phrasebook, and nothing leaves the app." },
  { id: "payment", question: "Does BackhaulLoop take payment?", answer: "No. The ledger and statements record modelled savings and the platform fee; the prototype does not move money." },
  { id: "estimates", question: "How accurate are the savings and CO₂ numbers?", answer: "They are modelled estimates from illustrative assumptions, not measurements. Validate them with a pilot before relying on them." },
  { id: "gps", question: "Is GPS required?", answer: "No. Live trip sharing is optional and device-reported. It does not change matching or payment." },
  { id: "why-not-visible", question: "The driver is active, so why can't I see them yet?", answer: "To stop one business following a van to another business's address, a sender sees the driver live only while their own stop is next. Until then Live deliveries says the driver is active and on another stop first, and shows the planned drop-off time. Once your stop is next, the van, the ETA and the time to drop appear automatically." },
  { id: "eta", question: "How is the ETA worked out?", answer: "From the straight-line distance between the driver's last GPS position and the next stop, lengthened by 30% for roads, at an average of 30 km/h. Before pickup, the time to drop also adds 5 minutes for loading and the drive from pickup to drop-off. It does not know about traffic, so treat it as a guide. It is shown only while the driver is sharing GPS." },
  { id: "time-taken", question: "Where can I see how long a delivery took?", answer: "Open the loop in My loops. The Timeline lists when it was confirmed, picked up and delivered, how long each stage took, and how that compares with the plan. The same times appear in the pickup and delivery notifications. Loops finished before this feature existed show some stages as not yet recorded." },
  { id: "arrival-alert", question: "Can the recipient be told when the driver is close?", answer: "Yes. On the tracking page they can choose Alert me when the driver is close. They get an on-screen message, a vibration on phones that support it, and a browser notification if the tab is in the background. It works only while the page stays open; it is not an SMS or email." },
  { id: "tour", question: "How do I replay the tour?", answer: "Open the account menu (top right) and choose Take the tour, press Ctrl K and type “tour”, or use the button at the top of this page." },
  { id: "install", question: "Can I install BackhaulLoop as an app?", answer: "Yes. In a browser that supports it, open the account menu and choose Install app, or use your browser's install option. Installed or not, if you lose your connection you will see an offline page with essential tips; trips and loops still need a connection." },
  { id: "feedback", question: "How do I report a problem or suggest something?", answer: "Choose Send feedback in the account menu or the command palette. It opens a prefilled GitHub issue that you review before sending; BackhaulLoop stores nothing and adds no personal details." },
  { id: "share-impact", question: "Can I share my results?", answer: "On the Savings ledger (and the Overview demo) use Share your impact to copy a text summary or download an image. It contains only the totals shown and a note that they are estimates." },
  { id: "delivery-code", question: "What if the recipient's code stops working?", answer: "After five wrong attempts the code locks. The sender can issue a replacement code." },
  { id: "tracking-link", question: "How do I stop someone using a tracking link?", answer: "Open the delivery in My loops and press Revoke link. It stops working immediately; otherwise it expires on its own after 72 hours." },
  { id: "sleeping", question: "The app says the backend is unavailable.", answer: "On the free plan the backend can pause after seven idle days. A scheduled health check keeps it awake, and the simulator keeps working without it." },
];

export const GLOSSARY: readonly GlossaryTerm[] = [
  { term: "Backhaul", meaning: "The return leg of a delivery trip, often driven empty." },
  { term: "Loop", meaning: "A matched pairing of one return trip and one delivery." },
  { term: "Corridor", meaning: "The strip around the driver's route within the maximum detour." },
  { term: "Detour limit", meaning: "The farthest the driver agrees to leave the original route to pick up or drop off." },
  { term: "Fleet DNA", meaning: "Your vehicle and business profile used to check cargo compatibility." },
  { term: "Zone label", meaning: "A coarse area name shown instead of an exact address until both sides accept." },
  { term: "Blind privacy", meaning: "Rival businesses can see that a delivery exists but not who or where." },
  { term: "Run sheet", meaning: "The driver's ordered list of pickups and drop-offs for a trip." },
  { term: "Cooperative", meaning: "A private membership network; only members can book each other's trips." },
  { term: "Savings ledger", meaning: "The monthly record of money saved, empty km used and CO₂ avoided." },
];

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: "Ctrl K", action: "Open the command palette to jump anywhere" },
  { keys: "?", action: "Open help for the page you are on" },
  { keys: "Esc", action: "Close a dialog or the palette" },
];

const norm = (s: string) => s.toLowerCase();
const tokens = (q: string) => norm(q).split(/\s+/).filter(Boolean);

export function pageHelpFor(pathname: string): PageHelp {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const matches = PAGE_HELP.filter((p) => clean === p.path || clean.startsWith(`${p.path}/`));
  matches.sort((a, b) => b.path.length - a.path.length);
  return matches[0] ?? PAGE_HELP.find((p) => p.path === "/dashboard")!;
}

export type HelpHit =
  | { kind: "page"; item: PageHelp }
  | { kind: "faq"; item: Faq }
  | { kind: "term"; item: GlossaryTerm };

const haystack = (hit: HelpHit) => {
  if (hit.kind === "page") return [hit.item.title, hit.item.summary, ...hit.item.steps, ...hit.item.tips].join(" ");
  if (hit.kind === "faq") return `${hit.item.question} ${hit.item.answer}`;
  return `${hit.item.term} ${hit.item.meaning}`;
};

const titleOf = (hit: HelpHit) => (hit.kind === "page" ? hit.item.title : hit.kind === "faq" ? hit.item.question : hit.item.term);

/** Every word must appear somewhere in the entry; entries whose title contains the words rank first. */
export function searchHelp(query: string): HelpHit[] {
  const words = tokens(query);
  if (words.length === 0) return [];
  const all: HelpHit[] = [
    ...PAGE_HELP.map((item) => ({ kind: "page" as const, item })),
    ...FAQ.map((item) => ({ kind: "faq" as const, item })),
    ...GLOSSARY.map((item) => ({ kind: "term" as const, item })),
  ];
  return all
    .map((hit, index) => {
      const text = norm(haystack(hit));
      if (!words.every((w) => text.includes(w))) return null;
      const title = norm(titleOf(hit));
      return { hit, index, score: words.filter((w) => title.includes(w)).length };
    })
    .filter((r): r is { hit: HelpHit; index: number; score: number } => r !== null)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((r) => r.hit);
}

/** True when a keypress should open page help: a bare "?" that is not being typed into a field. */
export function isHelpShortcut(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; target?: unknown }): boolean {
  if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey) return false;
  const t = e.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  const tag = t?.tagName?.toUpperCase();
  return !(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable);
}
