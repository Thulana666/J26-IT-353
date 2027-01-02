// Event Overview logic: turns analysed Sri Lankan articles into events on the
// map. No Next.js imports here so the tests can run with plain node.
//
// The NLP pipeline gives each article a category, a disease or hazard, and the
// districts its text names. It does not rate severity, score impact or rank
// events, so nothing here does either: events are ordered by number of
// reports, and a district's colour is the number of reports that say it is
// affected. A name alone is not enough ("the embassy in Colombo"): a sentence
// of the report has to connect the district to the event. That sentence is
// kept and shown as the reason.

const DAY = 86_400_000;

export const DISTRICT_PROVINCES = {
  Colombo: "Western", Gampaha: "Western", Kalutara: "Western",
  Kandy: "Central", Matale: "Central", "Nuwara Eliya": "Central",
  Galle: "Southern", Matara: "Southern", Hambantota: "Southern",
  Jaffna: "Northern", Kilinochchi: "Northern", Mannar: "Northern", Vavuniya: "Northern", Mullaitivu: "Northern",
  Batticaloa: "Eastern", Ampara: "Eastern", Trincomalee: "Eastern",
  Kurunegala: "North Western", Puttalam: "North Western",
  Anuradhapura: "North Central", Polonnaruwa: "North Central",
  Badulla: "Uva", Monaragala: "Uva",
  Ratnapura: "Sabaragamuwa", Kegalle: "Sabaragamuwa",
};
export const DISTRICTS = Object.keys(DISTRICT_PROVINCES);

// Map levels: how many reports say the district is affected.
export const LEVELS = [
  { key: "many", from: 10, label: "10 or more reports" },
  { key: "often", from: 5, label: "5 to 9 reports" },
  { key: "several", from: 2, label: "2 to 4 reports" },
  { key: "single", from: 1, label: "1 report" },
  { key: "none", from: 0, label: "Not reported" },
];
export const levelOf = (reports) => LEVELS.find((level) => reports >= level.from).key;

// Map levels when all events are shown: how many different events a district has.
export const EVENT_LEVELS = [
  { key: "many", from: 3, label: "3 or more events" },
  { key: "often", from: 2, label: "2 events" },
  { key: "single", from: 1, label: "1 event" },
  { key: "none", from: 0, label: "None reported" },
];
export const eventLevelOf = (events) => EVENT_LEVELS.find((level) => events >= level.from).key;

export const PERIODS = [
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];
export const DEFAULT_PERIOD = 90;
export const MAX_PERIOD = 365;

const HAZARD_LABELS = {
  flood: "Flooding",
  landslide: "Landslides",
  "cyclone / storm": "Cyclone and storms",
  "heavy rain / monsoon": "Heavy rain and monsoon",
  "earthquake / tsunami": "Earthquake or tsunami",
  "evacuation / displacement": "Evacuation and displacement",
  disaster: "Disaster, type not stated",
};
const CATEGORY_LABELS = {
  public_health: "Public health",
  natural_disaster: "Natural disaster",
  pharma_supply: "Pharmaceutical supply",
  logistics: "Logistics",
  geopolitical_trade: "Geopolitical / trade",
};
const capitalise = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// The pipeline opens a new event per place and month, so one outbreak spans
// several events. A topic joins them: same disease, or same hazard.
export function topicOf(event) {
  const category = event.analysis?.category ?? "other";
  const disease = event.analysis?.diseases?.[0] ?? event.disease?.name ?? null;
  const hazard = event.analysis?.hazard ?? null;
  const categoryLabel = CATEGORY_LABELS[category] ?? "Other";
  if (category === "natural_disaster" && hazard) {
    return { key: `hazard:${hazard}`, subject: hazard, isDisease: false, categoryLabel, label: HAZARD_LABELS[hazard] ?? capitalise(hazard) };
  }
  if (disease) {
    const name = disease.toLowerCase();
    return { key: `disease:${name}`, subject: name, isDisease: true, categoryLabel, label: capitalise(disease) };
  }
  return { key: `category:${category}`, subject: category, isDisease: false, categoryLabel, label: categoryLabel };
}

// ---------------------------------------------------------------------------
// Evidence: what a report says about a district
// ---------------------------------------------------------------------------

// Words that connect a district to a disease event or to a disaster.
const DISEASE_TERMS = /\b(cases?|infections?|outbreaks?|transmission|epicent(?:re|er)s?|deaths?)\b/i;
const HAZARD_TERMS =
  /\b(affected|displac\w+|damag\w+|destroy\w+|disrupt\w+|evacuat\w+|deaths?|dead|missing|safety cent(?:re|er)s?|hardest[- ]hit|worst[- ]hit|loss(?:es)?|flood\w*|landslides?|warnings?|camps)\b/i;
// Sentences that name a district for another reason: offices, meetings, courses.
const OTHER_REASON =
  /\b(embassy|workshop|training|trained|meetings?|contacts?|hospital|university|price index|focal points?|assessments? (?:were|was) (?:conducted|undertaken|carried out))\b/i;
// "Colombo, 17 December 2025 –" at the start of a press release.
const DATELINE = /\b[A-Z][a-z]+, \d{1,2} [A-Z][a-z]+ \d{4}\s*[–—-]/g;
const EXCERPT_LENGTH = 190;

const sentencesOf = (text) =>
  text.replace(/\s+/g, " ").replace(DATELINE, " ").split(/(?<=[.!?])\s+(?=[A-Z“"•\d])/).map((s) => s.replace(/^[•\-\s]+|^INTRODUCTION\s+/gi, "").trim());

// Part of a sentence that fits the page and still contains the district name.
function excerpt(sentence, name) {
  if (sentence.length <= EXCERPT_LENGTH) return sentence;
  const at = sentence.indexOf(name);
  const start = at + name.length < EXCERPT_LENGTH - 20 ? 0 : sentence.indexOf(" ", Math.max(0, at - EXCERPT_LENGTH / 2)) + 1;
  const cut = sentence.slice(start, start + EXCERPT_LENGTH);
  const end = start + EXCERPT_LENGTH >= sentence.length ? cut : `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "")}…`;
  return `${start > 0 ? "…" : ""}${end}`;
}

// { district: { text, warning } } for the districts a report says are affected.
// `places` are the district names the pipeline extracted from the article.
export function findEvidence({ title, text, places, isDisease }) {
  const terms = isDisease ? DISEASE_TERMS : HAZARD_TERMS;
  const sentences = [title, ...sentencesOf(text ?? "")].filter((s) => terms.test(s) && !OTHER_REASON.test(s));
  const evidence = {};
  for (const { name, matched } of places) {
    const own = sentences.filter((s) => s.includes(name) || (matched && s.includes(matched)));
    if (own.length === 0) continue;
    // The body says more than the title; among body sentences the first one leads.
    const sentence = own.find((s) => s !== title) ?? title;
    evidence[name] = {
      text: excerpt(sentence, sentence.includes(name) ? name : matched),
      warning: /\bwarnings?\b/i.test(`${title} ${sentence}`),
    };
  }
  return evidence;
}

// The National Dengue Control Unit's weekly updates state, in words, how many
// suspected cases were reported and each listed district's share of them, e.g.
// "... Kandy (13.6%) ... the rest of Colombo District 18.5%". Colombo is given
// as municipal council + rest of the district, so both are added. Kalmunai is
// a health region inside Ampara, not a district, and is left out.
export function parseCaseReport(text) {
  if (!text || !/% of total cases/i.test(text)) return null;
  // Some reports quote several weeks one after another; their shares cannot be added up.
  if (text.match(/% of total cases/gi).length > 1) return null;
  const shares = {};
  const pattern = /(Colombo Municipal Council|[A-Z][a-z]+(?: Eliya)?)(?: \(CMC\))?(?: District)?(?: contributing)? \(?(\d+(?:\.\d+)?)\s?%/g;
  for (const [, place, value] of text.matchAll(pattern)) {
    const name = place === "Colombo Municipal Council" ? "Colombo" : place;
    if (DISTRICT_PROVINCES[name]) shares[name] = Math.round(((shares[name] ?? 0) + Number(value)) * 10) / 10;
  }
  const total = Object.values(shares).reduce((a, b) => a + b, 0);
  if (total === 0 || total > 100.5) return null; // wording changed: better nothing than a wrong figure
  const count = /([\d,]+) suspected \w+ cases were reported/i.exec(text);
  return { shares, cases: count ? Number(count[1].replaceAll(",", "")) : null };
}

// ---------------------------------------------------------------------------
// Database rows -> small objects that can be sent to the browser
// ---------------------------------------------------------------------------

export function toEvents(rows) {
  return rows.map((row) => ({ id: row.id, severity: row.severity ?? null, topic: topicOf(row) }));
}

// `content` is only present for articles that name a district; it stays on the server.
export function toReports(articles, events) {
  const topics = new Map(events.map((e) => [e.id, e.topic]));
  return articles
    .filter((a) => topics.has(a.event_id) && a.published_at)
    .map((a) => {
      const places = (a.places ?? []).filter((p) => p.type === "district" && DISTRICT_PROVINCES[p.name]);
      return {
        id: a.id,
        eventId: a.event_id,
        title: a.title,
        url: a.url,
        source: a.source?.name ?? null,
        publishedAt: a.published_at,
        needsReview: a.needs_review ?? false,
        alertLevel: /Alert level:\s*(\w+)/i.exec((a.alerts ?? []).map((i) => i.text).join("\n"))?.[1] ?? null,
        caseReport: parseCaseReport(a.content),
        named: places.map((p) => p.name),
        evidence: findEvidence({ title: a.title, text: a.content ?? a.summary, places, isDisease: topics.get(a.event_id).isDisease }),
      };
    });
}

// ---------------------------------------------------------------------------
// Events of a period
// ---------------------------------------------------------------------------

const SEVERITIES = ["low", "medium", "high", "critical"];

function summarise(topic, reports, events) {
  const newest = [...reports].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const districts = DISTRICTS.map((name) => {
    const affected = newest.filter((r) => r.evidence[name]);
    const latest = affected[0] ?? null;
    return {
      name,
      province: DISTRICT_PROVINCES[name],
      count: affected.length,
      level: levelOf(affected.length),
      reports: affected,
      // Named without any statement that it is affected.
      mentions: newest.filter((r) => r.named.includes(name) && !r.evidence[name]).length,
      warningOnly: affected.length > 0 && affected.every((r) => r.evidence[name].warning),
      reason: latest && {
        report: latest,
        text: latest.evidence[name].text,
        caseShare: latest.caseReport?.shares[name] ?? null,
      },
    };
  });
  return {
    ...topic,
    reports: newest,
    districts,
    // Most reports first; equal counts by published case share, then newest report.
    affected: districts
      .filter((d) => d.count > 0)
      .sort(
        (a, b) =>
          b.count - a.count ||
          (b.reason.caseShare ?? 0) - (a.reason.caseShare ?? 0) ||
          b.reason.report.publishedAt.localeCompare(a.reason.report.publishedAt) ||
          a.name.localeCompare(b.name)
      ),
    located: newest.filter((r) => Object.keys(r.evidence).length > 0).length,
    cases: newest.find((r) => r.caseReport?.cases)?.caseReport.cases ?? null,
    severity: events.map((e) => e.severity).filter(Boolean).sort((a, b) => SEVERITIES.indexOf(b) - SEVERITIES.indexOf(a))[0] ?? null,
    alertLevel: newest.find((r) => r.alertLevel)?.alertLevel ?? null,
    needsReview: newest.filter((r) => r.needsReview).length,
  };
}

// Events with a report in the period. Most reports first, then newest report:
// an order of how much is reported, not of how severe an event is.
export function buildTopics({ reports, events }, { days = DEFAULT_PERIOD, now = Date.now() } = {}) {
  const eventById = new Map(events.map((e) => [e.id, e]));
  const groups = new Map();
  for (const report of reports) {
    const age = now - Date.parse(report.publishedAt);
    if (age > days * DAY || age < -DAY) continue;
    const { topic } = eventById.get(report.eventId);
    if (!groups.has(topic.key)) groups.set(topic.key, { topic, items: [] });
    groups.get(topic.key).items.push(report);
  }
  return [...groups.values()]
    .map(({ topic, items }) => {
      const eventIds = [...new Set(items.map((r) => r.eventId))];
      return { ...summarise(topic, items, eventIds.map((id) => eventById.get(id))), eventIds };
    })
    .sort((a, b) => b.reports.length - a.reports.length || b.reports[0].publishedAt.localeCompare(a.reports[0].publishedAt));
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The same events seen from the districts: what is reported in each one. Most
// reports first, then published case share, then number of events: an order of
// how much is reported. Events stay side by side, without one impact value.
export function buildAreas(topics) {
  return DISTRICTS.map((name) => {
    const entries = topics
      .map((topic) => ({ topic, district: topic.districts.find((d) => d.name === name) }))
      .filter((entry) => entry.district.count > 0)
      .sort((x, y) => y.district.count - x.district.count);
    return {
      name,
      entries,
      reports: entries.reduce((sum, entry) => sum + entry.district.count, 0),
      caseShare: Math.max(0, ...entries.map((entry) => entry.district.reason.caseShare ?? 0)),
    };
  })
    .filter((area) => area.entries.length > 0)
    .sort((x, y) => y.reports - x.reports || y.caseShare - x.caseShare || y.entries.length - x.entries.length || x.name.localeCompare(y.name));
}

// One or two sentences on where the event is reported, from its own records.
export function describeTopic(topic) {
  const total = topic.reports.length;
  const areas = topic.affected.length;
  if (areas === 0) {
    return `${total === 1 ? "The only report does" : `The ${total} reports do`} not say which districts are affected, so the map is blank.`;
  }
  const districts = count(areas, "district");
  if (topic.affected.every((d) => d.warningOnly)) {
    return `${count(topic.located, "report")} ${topic.located === 1 ? "carries" : "carry"} warnings for ${districts}. No actual damage is reported there in this period.`;
  }
  const warned = topic.affected.filter((d) => d.warningOnly).length;
  const warnings = warned > 0 ? ` ${warned} of them only had warnings.` : "";
  const rest = total - topic.located;
  const others = rest > 0 ? ` The other ${count(rest, "report")} ${rest === 1 ? "does" : "do"} not say where.` : "";
  return `${count(topic.located, "report")} ${topic.located === 1 ? "describes" : "describe"} ${topic.isDisease ? "cases" : "effects"} in ${districts}.${warnings}${others}`;
}
