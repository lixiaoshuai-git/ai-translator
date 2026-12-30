'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  DEFAULT_CONFIG,
  buildTextMessages,
  buildImageMessages,
  parseModelResult,
  validateConfig,
  formatApiError,
  createTranslator
} = require('../src/translator');

const BASE_CFG = {
  ...DEFAULT_CONFIG,
  apiKey: 'sk-test-key-123456',
  apiModel: 'glm-4-flash',
  visionModel: 'glm-4v-flash'
};

test('parseModelResult parses plain JSON for word', () => {
  const raw = JSON.stringify({
    type: 'word',
    original: 'serendipity',
    phonetic: '/ˌserənˈdɪpəti/',
    partOfSpeech: 'n.',
    enDef: 'the occurrence of events by chance in a happy way',
    zhDef: '意外发现珍奇事物的运气',
    example: 'Meeting her was pure serendipity. 遇见她纯属机缘巧合。'
  });
  const r = parseModelResult(raw);
  assert.equal(r.type, 'word');
  assert.equal(r.source, 'serendipity');
  assert.equal(r.extra.zhDef, '意外发现珍奇事物的运气');
  assert.match(r.plainText, /serendipity/);
  assert.match(r.plainText, /意外发现/);
});

test('parseModelResult strips markdown fences and prose wrappers', () => {
  const body = '{"type":"text","original":"Hello world","translation":"你好，世界"}';
  for (const wrapped of [
    '```json\n' + body + '\n```',
    '好的，以下是结果：\n```json\n' + body + '\n```\n希望对你有帮助！',
    '结果：' + body + '（完）'
  ]) {
    const r = parseModelResult(wrapped);
    assert.equal(r.type, 'text');
    assert.equal(r.translation, '你好，世界');
  }
});

test('parseModelResult falls back gracefully on non-JSON model output', () => {
  const raw = '这是一段模型未按 JSON 输出的普通译文。';
  const r = parseModelResult(raw);
  assert.equal(r.type, 'text');
  assert.equal(r.translation, raw);
  assert.equal(r.plainText, raw);
});

test('parseModelResult handles question without duplicating answer/analysis', () => {
  const raw = JSON.stringify({
    type: 'question',
    original: '1 + 1 = ?',
    answer: '2',
    analysis: '基础加法',
    translation: ''
  });
  const r = parseModelResult(raw);
  assert.equal(r.type, 'question');
  assert.equal(r.extra.answer, '2');
  assert.equal(r.extra.analysis, '基础加法');
  assert.equal(r.plainText, '答案：2\n解析：基础加法');
});

test('buildTextMessages supports both auto and explicit source language', () => {
  const auto = buildTextMessages('hello', 'auto', 'zh');
  assert.match(auto[1].content, /自动检测源语言/);
  assert.match(auto[0].content, /中文/);

  const explicit = buildTextMessages('こんにちは', 'ja', 'en');
  assert.match(explicit[1].content, /日文/);
  assert.match(explicit[0].content, /英文/);
});

test('buildImageMessages omits detail param for Zhipu and keeps it for OpenAI', () => {
  const z = buildImageMessages('data:image/png;base64,AAA', 'auto', 'zh', { isZhipu: true });
  const o = buildImageMessages('data:image/png;base64,AAA', 'auto', 'zh', { isZhipu: false });
  const zImg = z[1].content.find(p => p.type === 'image_url').image_url;
  const oImg = o[1].content.find(p => p.type === 'image_url').image_url;
  assert.equal('detail' in zImg, false);
  assert.equal(oImg.detail, 'high');
});

test('validateConfig rejects missing key, legacy dummy 123456789, and bad vision model', () => {
  assert.match(validateConfig({ ...BASE_CFG, apiKey: '' }), /API Key/);
  assert.match(validateConfig({ ...BASE_CFG, apiKey: '123456789' }), /API Key/);
  assert.match(validateConfig({ ...BASE_CFG, apiUrl: 'not-a-url' }), /API 地址/);
  assert.match(validateConfig({ ...BASE_CFG, visionModel: 'deepseek-chat' }, { vision: true }), /视觉模型/);
  assert.equal(validateConfig(BASE_CFG), null);
  assert.equal(validateConfig(BASE_CFG, { vision: true }), null);
});

test('translateText and translateImage both go through the same unified request and parser', async () => {
  const calls = [];
  const mockPost = async (url, body, opts) => {
    calls.push({ url, body, opts });
    return {
      data: {
        choices: [{ message: { content: JSON.stringify({ type: 'text', original: 'hi', translation: '你好' }) } }]
      }
    };
  };
  const t = createTranslator({ httpPost: mockPost });
  const r1 = await t.translateText(BASE_CFG, { text: 'hi', targetLang: 'zh' });
  const r2 = await t.translateImage(BASE_CFG, { imageData: 'data:image/png;base64,AAA' });

  assert.equal(r1.success, true);
  assert.equal(r2.success, true);
  assert.equal(r1.translation, r2.translation);
  assert.equal(r1.plainText, r2.plainText);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.model, 'glm-4-flash');
  assert.equal(calls[1].body.model, 'glm-4v-flash');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer sk-test-key-123456');
  // Zhipu endpoint: no sampling params added
  assert.equal('temperature' in calls[0].body, false);

  // Non-Zhipu endpoint adds temperature: 0.1
  const openaiCfg = { ...BASE_CFG, apiUrl: 'https://api.openai.com/v1/chat/completions' };
  await t.translateText(openaiCfg, { text: 'hi' });
  assert.equal(calls[2].body.temperature, 0.1);
});

test('translateText blocks unconfigured key without making HTTP request', async () => {
  let called = 0;
  const t = createTranslator({ httpPost: async () => { called++; } });
  const r = await t.translateText({ ...BASE_CFG, apiKey: '123456789' }, { text: 'hello' });
  assert.equal(r.success, false);
  assert.match(r.error, /API Key/);
  assert.equal(called, 0);
});

test('formatApiError maps 401/429/timeouts and never includes Authorization headers', () => {
  const e401 = { response: { status: 401, data: { error: { message: 'Invalid API key' } } }, config: { headers: { Authorization: 'Bearer secret' } } };
  const msg401 = formatApiError(e401);
  assert.match(msg401, /401/);
  assert.doesNotMatch(msg401, /Bearer secret/);

  assert.match(formatApiError({ response: { status: 429, data: {} } }), /429/);
  assert.match(formatApiError({ code: 'ECONNABORTED', message: 'timeout of 60000ms exceeded' }), /超时/);
});
