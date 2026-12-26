const STOP_WORDS = new Set(
  `a about after again all also am an and any are as at be because been before being but by can
   could did do does doing don't down each even for from further get got had has have having he her
   here hers herself him himself his how i if in into is it its itself just let's me more most my
   myself no nor not now of off on once only or other our ours ourselves out over own same she should
   so some such than that the their theirs them themselves then there these they this those through to
   too under until up very was we were what when where which while who why will with would you your
   yours yourself yourselves im ive ill id youre youve youll youd were wasnt didnt dont cant wont
   yeah yes okay ok lol media omitted`.split(/\s+/),
);

const TIME = String.raw`\d{1,2}:\d{2}(?::\d{2})?(?:\s*[ap]\.?\s?m\.?)?`;
const BRACKETED = new RegExp(
  String.raw`^\[(?<date>[^\]]*?\d),?\s+(?<time>${TIME})\]\s+(?<sender>[^:\n]+):\s?(?<body>.*)$`,
  "i",
);
const DASHED = new RegExp(
  String.raw`^(?<date>\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4}),?\s+(?<time>${TIME})\s+-\s+(?<sender>[^:\n]+):\s?(?<body>.*)$`,
  "i",
);
const BRACKETED_EVENT = new RegExp(String.raw`^\[[^\]]*?\d,?\s+${TIME}\]\s+`, "i");
const DASHED_EVENT = new RegExp(
  String.raw`^\d{1,4}[/.\-]\d{1,2}[/.\-]\d{1,4},?\s+${TIME}\s+-\s+`,
  "i",
);

// iOS scatters invisible direction marks (U+200E and friends) through exports:
// before the timestamp of attachment and system lines, at the start of their
// text, and around phone numbers used as sender names.
const INVISIBLE = /[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const LEADING_INVISIBLE = /^[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]+/;

const ATTACHMENT_KINDS = String.raw`(?:image|video|audio|sticker|gif|document|contact card|video note)`;
// A line that is nothing but a placeholder: "image omitted", "<Media omitted>",
// "IMG-0001.jpg (file attached)", "<attached: 0001-PHOTO.jpg>".
const ATTACHMENT_LINE = new RegExp(
  String.raw`^(?:<media omitted>|${ATTACHMENT_KINDS} omitted|<attached: [^<>]+>|.+\.[a-z0-9]{2,5} \(file attached\))$`,
  "i",
);
// iOS puts U+200E before the placeholder, after any caption or document name.
const MARKED_ATTACHMENT = new RegExp(
  String.raw`^(?<lead>.*?)\u200e(?:${ATTACHMENT_KINDS} omitted|<attached: [^<>]+>)$`,
  "i",
);
const DOCUMENT_ATTACHMENT = /\u200e?document omitted$/i;
const LOCATION = /^\u200e?(?:live location shared|location: https?:\/\/\S+)$/i;
// Android writes these without any mark, as an ordinary message.
const DELETED = /^(?:this message was deleted|you deleted this message)\.?$/i;
const EDITED = /\s*\u200e?<this message was edited>\s*$/i;
// Notices iOS writes under a sender's name (often the group's). They are only
// treated as notices when they carry the U+200E mark, so typed text is kept.
const IOS_NOTICE =
  /^\u200e(?:messages (?:and calls |to this (?:chat|group) )|.*\b(?:created (?:this )?group|added|removed|left$|joined using|changed the subject|changed this group|changed the group|changed their phone number|changed to a new number|turned (?:on|off) disappearing|pinned a message|security code|now an admin|deleted this group)|(?:missed )?(?:group )?(?:voice|video) call|this message was deleted|you deleted this message|waiting for this message)/i;
// Android group notices can contain a colon, for example in a quoted subject.
const NOTICE_SENDER = /\b(?:created group|changed the subject|changed the group|added|removed)\b.*["\u201c]/i;

export class ChatFormatError extends Error {
  constructor(message) {
    super(message);
    this.name = "ChatFormatError";
  }
}

function normalizeLine(line) {
  return line.replace(/[\u00a0\u202f]/g, " ").replace(LEADING_INVISIBLE, "");
}

function cleanSender(sender) {
  return sender.replace(INVISIBLE, "").replace(/^~\s*/, "").trim();
}

// Splits one message body into the words the person typed and the number of
// attachments on it, so a caption or a following line is never thrown away.
function readBody(body) {
  const text = [];
  let media = 0;
  for (const line of body.split("\n")) {
    const trimmed = line.replace(EDITED, "").trim();
    const bare = trimmed.replace(INVISIBLE, "").trim();
    const marked = trimmed.match(MARKED_ATTACHMENT);
    if (DOCUMENT_ATTACHMENT.test(trimmed) && trimmed.includes("\u200e")) {
      media += 1;
    } else if (ATTACHMENT_LINE.test(bare) || LOCATION.test(trimmed)) {
      media += 1;
    } else if (marked) {
      media += 1;
      const caption = marked.groups.lead.replace(INVISIBLE, "").trim();
      if (caption) text.push(caption);
    } else if (bare) {
      text.push(bare);
    }
  }
  return { text: text.join("\n"), media };
}

/**
 * Returns every real message in order. `body` holds only typed text (empty for
 * a bare attachment) and `media` counts the attachments sent with it. System
 * notices and deleted messages are left out.
 */
export function parseChat(text) {
  if (typeof text !== "string") {
    throw new TypeError("Chat input must be text.");
  }

  const messages = [];
  let current = null;

  for (const rawLine of text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split("\n")) {
    const line = normalizeLine(rawLine);
    const match = line.match(BRACKETED) ?? line.match(DASHED);

    if (match?.groups) {
      const { body } = match.groups;
      if (IOS_NOTICE.test(body) || DELETED.test(body.trim()) || NOTICE_SENDER.test(match.groups.sender)) {
        current = null;
        continue;
      }
      current = {
        date: match.groups.date.replace(INVISIBLE, "").trim(),
        time: match.groups.time.trim(),
        sender: cleanSender(match.groups.sender),
        body,
      };
      messages.push(current);
      continue;
    }

    if (BRACKETED_EVENT.test(line) || DASHED_EVENT.test(line)) {
      current = null;
      continue;
    }

    if (current && rawLine) {
      current.body += `\n${rawLine}`;
    }
  }

  return messages.map((message) => {
    const { text: body, media } = readBody(message.body);
    return { ...message, body, media };
  });
}

export function tokenize(text) {
  return text.toLocaleLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) ?? [];
}

function parseHour(time) {
  const normalized = time.toLocaleLowerCase().replaceAll(".", "").trim();
  const hour = Number.parseInt(normalized.split(":", 1)[0], 10);
  if (normalized.endsWith("pm") && hour < 12) return hour + 12;
  if (normalized.endsWith("am") && hour === 12) return 0;
  return hour >= 0 && hour <= 23 ? hour : null;
}

export function analyseChat(text) {
  const parsed = parseChat(text);
  const media = parsed.reduce((total, message) => total + message.media, 0);
  // Word, rhythm and message counts describe typed messages; attachments are
  // counted separately so nothing is mistaken for text.
  const messages = parsed.filter((message) => message.body);
  if (messages.length < 2) {
    throw new ChatFormatError(
      "I could not find enough messages. Export a WhatsApp chat without media, then paste or open the .txt file.",
    );
  }

  const people = new Map();
  const words = new Map();
  const dates = new Set();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  let totalWords = 0;

  for (const message of messages) {
    const tokens = tokenize(message.body);
    totalWords += tokens.length;
    dates.add(message.date);

    const participant = people.get(message.sender) ?? {
      name: message.sender,
      messages: 0,
      words: 0,
    };
    participant.messages += 1;
    participant.words += tokens.length;
    people.set(message.sender, participant);

    for (const word of tokens) {
      if (!STOP_WORDS.has(word) && !/^\d+$/.test(word)) {
        words.set(word, (words.get(word) ?? 0) + 1);
      }
    }

    const hour = parseHour(message.time);
    if (hour !== null) hours[hour].count += 1;
  }

  const participants = [...people.values()].sort(
    (left, right) => right.messages - left.messages || left.name.localeCompare(right.name),
  );
  const topWords = [...words.entries()]
    .sort(([leftWord, leftCount], [rightWord, rightCount]) =>
      rightCount - leftCount || leftWord.localeCompare(rightWord),
    )
    .slice(0, 12)
    .map(([word, count]) => ({ word, count }));

  return {
    summary: {
      messages: messages.length,
      media,
      words: totalWords,
      participants: participants.length,
      activeDays: dates.size,
      averageWords: totalWords / messages.length,
      firstDate: messages[0].date,
      lastDate: messages.at(-1).date,
    },
    participants,
    topWords,
    hours,
  };
}
