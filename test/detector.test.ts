import { describe, expect, test } from "bun:test";
import { stripHarnessWrappers } from "../src/adapters/clean.ts";
import { detect } from "../src/detector/index.ts";

describe("Russian & English profanity detector", () => {
  test("detects core Russian mat, prefixes, alternations, and slang", () => {
    const cases: Array<[string, string]> = [
      ["блять", "блять"],
      ["бляяяять", "блять"],
      ["бдять", "блять"],
      ["хуита", "хуй"],
      ["хуйня", "хуй"],
      ["нахуевертил", "хуй"],
      ["однохуйственно", "хуй"],
      ["хули", "хуй"],
      ["пиздец", "пиздец"],
      ["пизжу", "пиздец"],
      ["спизжу", "пиздец"],
      ["остопиздеть", "пиздец"],
      ["ебать", "ебать"],
      ["подзаебаться", "ебать"],
      ["подъябывать", "ебать"],
      ["ебейшая", "ебать"],
      ["еблан", "еблан"],
      ["ебанат", "еблан"],
      ["долбоёб", "долбоёб"],
      ["уёбище", "уёбище"],
      ["поуебищному", "уёбище"],
      ["сучий", "сука"],
      ["отмудохать", "мудак"],
      ["педераст", "пидор"],
      ["раззалупаться", "залупа"],
      ["высраться", "срать"],
      ["дрисня", "срать"],
      ["обоссаться", "ссать"],
      ["вздрачивать", "дрочить"],
      ["отхерачить", "хер"],
      ["придурок", "придурок"],
      ["дурак", "дурак"],
      ["хз", "хз"],
    ];

    for (const [word, expectedGroup] of cases) {
      const res = detect(word);
      expect(res.count, `expected "${word}" to match`).toBe(1);
      expect(res.matches[0]?.group).toBe(expectedGroup);
      expect(res.matches[0]?.lang).toBe("ru");
    }
  });

  test("detects obfuscated homoglyphs, leetspeak, and censored asterisks", () => {
    const obfuscated = [
      "хyй",
      "6лять",
      "п1здец",
      "бл9ть",
      "сyка",
      "траxать",
      "б****",
      "х****",
      "е*****",
      "п*****",
      "f***",
      "s***",
    ];
    for (const word of obfuscated) {
      const res = detect(word);
      expect(res.count, `expected obfuscated "${word}" to match`).toBe(1);
    }
  });

  test("detects English profanity and common typos", () => {
    const enCases = [
      "fuck",
      "fucking",
      "fucknig",
      "fukcing",
      "shitload",
      "dogshit",
      "bullshit",
      "dumbass",
      "wtf",
      "cunt",
      "bastard",
    ];
    for (const word of enCases) {
      const res = detect(word, { lang: "en" });
      expect(res.count, `expected EN "${word}" to match`).toBe(1);
      expect(res.matches[0]?.lang).toBe("en");
    }
  });

  test("avoids false positives on benign Russian, English, URLs, paths, and code blocks", () => {
    const cleanSentences = [
      "нужно употреблять меньше памяти и не оскорблять команду",
      "подебажить этот баг, просрочка токена, сравнение сразу сработало посреди дня",
      "сделать себе копию, тебе тоже, веб-приложение, ребенок, мебель, учебный проект",
      "подстрахуйся, не психуй, заштрихуй, художник, хурма, хулиган, эпоха, поход",
      "маркдаун, макдаун, даунгрейд, дропдаун, очки, точка, карточка, цепочка",
      "команда, мандарин, мандат, природа, народ, город, плохой, неплохо, тупик, доступ",
      "парикмахер, шумахер, херсон, рассказ, рассада, масса, класс, стресс, процесс",
      "спам spam nah yeah nope ok аборт прикинуть закончил сосед сосна фигура конфиг",
      "проверить https://example.com/fuck/blyat и /Users/dev/shit/code",
      "```ts\nconst x = 'блять fuck';\n```",
    ];

    for (const sentence of cleanSentences) {
      const res = detect(sentence);
      expect(res.count, `false positive in "${sentence}": ${JSON.stringify(res.matches)}`).toBe(0);
    }
  });

  test("strips harness wrappers and ignores injected boilerplate", () => {
    expect(
      stripHarnessWrappers("<t3_code_instructions>rules</t3_code_instructions><user_request>привет</user_request>")
    ).toBe("привет");
    expect(stripHarnessWrappers("<environment_context>foo</environment_context>")).toBeNull();
    expect(stripHarnessWrappers("# AGENTS.md instructions for /repo")).toBeNull();
  });
});
