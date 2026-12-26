import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { analyseChat, parseChat } from "../static/analyser.mjs";

// Synthetic exports written to mirror the real byte layout of each platform.
const LRM = "\u200e";
const NNBSP = "\u202f";

const bodies = (messages) => messages.map(({ sender, body }) => `${sender}: ${body}`);

describe("iPhone exports", () => {
  it("keeps the message before and after a marked attachment line", () => {
    const chat = [
      "[2026/08/01, 18:00:00] Alex: See you at the braai tonight",
      `${LRM}[2026/08/01, 18:01:00] Sam: ${LRM}image omitted`,
      "[2026/08/01, 18:02:00] Alex: Lovely",
      "[2026/08/01, 18:03:00] Sam: Bring ice",
    ].join("\r\n");
    const result = analyseChat(chat);
    assert.equal(result.summary.messages, 3);
    assert.equal(result.summary.media, 1);
    assert.ok(result.topWords.some(({ word }) => word === "braai"));
    assert.ok(!result.topWords.some(({ word }) => word === "image"));
  });

  it("handles a 24 hour group chat with every attachment and notice form", () => {
    const chat = [
      `[01/08/2026, 09:00:00] Braai Crew: ${LRM}Messages and calls are end-to-end encrypted. Only people in this chat can read them.`,
      `${LRM}[01/08/2026, 09:00:05] Braai Crew: ${LRM}Alex created group ${LRM}\u201cBraai Crew\u201d`,
      `[01/08/2026, 09:00:09] Braai Crew: ${LRM}Alex added you`,
      "[01/08/2026, 09:01:00] Alex: Who is bringing wood?",
      "I have charcoal",
      "and firelighters",
      `${LRM}[01/08/2026, 09:02:00] Sam: ${LRM}video omitted`,
      `${LRM}[01/08/2026, 09:02:10] Sam: ${LRM}audio omitted`,
      `${LRM}[01/08/2026, 09:02:20] Sam: ${LRM}sticker omitted`,
      `${LRM}[01/08/2026, 09:02:30] Sam: ${LRM}GIF omitted`,
      `${LRM}[01/08/2026, 09:02:40] Sam: list.pdf \u2022 ${LRM}2 pages ${LRM}document omitted`,
      `${LRM}[01/08/2026, 09:02:50] Sam: ${LRM}Contact card omitted`,
      `[01/08/2026, 09:03:00] \u202a+27 82 000 0000\u202c: I will bring rolls ${LRM}<This message was edited>`,
      `[01/08/2026, 09:04:00] ~${NNBSP}Priya: Count me in`,
      `${LRM}[01/08/2026, 09:05:00] Sam: ${LRM}<attached: 00000012-PHOTO-2026-08-01.jpg>`,
      `[01/08/2026, 09:06:00] Priya: Look at this fire ${LRM}image omitted`,
      `[01/08/2026, 09:07:00] Sam: ${LRM}This message was deleted.`,
      `[01/08/2026, 09:08:00] Braai Crew: ${LRM}Priya left`,
      `[01/08/2026, 09:09:00] Alex: ${LRM}Missed voice call`,
    ].join("\n");
    assert.deepEqual(bodies(parseChat(chat)).filter((line) => !line.endsWith(": ")), [
      "Alex: Who is bringing wood?\nI have charcoal\nand firelighters",
      "+27 82 000 0000: I will bring rolls",
      "Priya: Count me in",
      "Priya: Look at this fire",
    ]);
    const { summary, participants } = analyseChat(chat);
    assert.equal(summary.messages, 4);
    assert.equal(summary.media, 8);
    assert.deepEqual(participants.map(({ name }) => name), ["Priya", "+27 82 000 0000", "Alex"]);
  });

  it("reads 12 hour times with narrow no-break spaces", () => {
    const chat = [
      `[8/1/26, 9:05:00${NNBSP}AM] Alex: Morning`,
      `${LRM}[8/1/26, 9:06:00${NNBSP}PM] Sam: ${LRM}image omitted`,
      `[8/1/26, 12:07:00${NNBSP}a.m.] Sam: Midnight`,
    ].join("\n");
    const { summary, hours } = analyseChat(chat);
    assert.equal(summary.messages, 2);
    assert.equal(summary.media, 1);
    assert.equal(hours[9].count, 1);
    assert.equal(hours[0].count, 1);
  });

  it("keeps a poll and typed text that merely mentions an omitted image", () => {
    const messages = parseChat(
      [
        "[01/08/2026, 09:00:00] Alex: the image omitted was my favourite",
        `[01/08/2026, 09:01:00] Sam: ${LRM}POLL:`,
        "Saturday or Sunday?",
        `${LRM}OPTION: Saturday ${LRM}(1 vote)`,
        "[01/08/2026, 09:02:00] Alex: Sam left the keys and added nothing",
      ].join("\n"),
    );
    assert.equal(messages.length, 3);
    assert.ok(messages.every(({ media, body }) => media === 0 && body));
    assert.ok(messages[1].body.includes("Saturday or Sunday?"));
  });
});

describe("Android exports", () => {
  it("counts omitted and attached media, keeps captions and skips notices", () => {
    const chat = [
      "2026/08/01, 09:00 - Messages and calls are end-to-end encrypted.",
      '2026/08/01, 09:00 - Alex created group "Braai: the sequel"',
      '2026/08/01, 09:00 - Alex changed the subject from "Braai: one" to "Braai: two"',
      "2026/08/01, 09:01 - Alex added Sam",
      "2026/08/01, 09:02 - Alex: Wood is sorted",
      "2026/08/01, 09:03 - Sam: <Media omitted>",
      "2026/08/01, 09:04 - Sam: IMG-20260801-WA0001.jpg (file attached)",
      "Look at this fire",
      `2026/08/01, 09:05 - Alex: ${LRM}PTT-20260801-WA0002.opus (file attached)`,
      "2026/08/01, 09:06 - Sam: location: https://maps.google.com/?q=-33.9,18.4",
      "2026/08/01, 09:07 - Alex: This message was deleted",
      "2026/08/01, 09:08 - Sam: You deleted this message",
      "2026/08/01, 09:09 - Alex: See you there <This message was edited>",
    ].join("\n");
    assert.deepEqual(bodies(parseChat(chat)).filter((line) => !line.endsWith(": ")), [
      "Alex: Wood is sorted",
      "Sam: Look at this fire",
      "Alex: See you there",
    ]);
    const { summary, topWords } = analyseChat(chat);
    assert.equal(summary.messages, 3);
    assert.equal(summary.media, 4);
    assert.ok(!topWords.some(({ word }) => ["deleted", "edited", "attached"].includes(word)));
  });

  it("reads 12 hour times with a narrow no-break space before am or pm", () => {
    const { hours, summary } = analyseChat(
      `8/1/26, 9:42${NNBSP}PM - Alex: Evening\n8/1/26, 12:00${NNBSP}pm - Sam: Lunch`,
    );
    assert.equal(summary.messages, 2);
    assert.equal(hours[21].count, 1);
    assert.equal(hours[12].count, 1);
  });
});
