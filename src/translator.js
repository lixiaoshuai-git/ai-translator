'use strict';

/**
 * Unified translation core used by both text input and screenshot OCR.
 * Pure logic + injectable HTTP client so it can be unit-tested offline.
 */

const axios = require('axios');

const DEFAULT_CONFIG = {
  apiKey: '',
  apiUrl: 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
  apiModel: 'glm-4-flash',
  visionModel: 'glm-4v-flash',
  sourceLang: 'auto',
  targetLang: 'zh',
  shortcut: 'Ctrl+Shift+S',
  copyToClipboard: false
};

const LANG_NAMES = {
  zh: '中文',
  en: '英文',
  ja: '日文',
  ko: '韩文',
  fr: '法文',
  de: '德文',
  es: '西班牙文',
  ru: '俄文',
  ar: '阿拉伯文',
  pt: '葡萄牙文',
  it: '意大利文',
  auto: '自动检测'
};

function langName(code, fallback = '中文') {
  return LANG_NAMES[code] || code || fallback;
}

function isZhipuEndpoint(apiUrl) {
  return /bigmodel\.cn/i.test(apiUrl || '');
}

/**
 * Shared JSON contract for word / question / text across text and vision inputs.
 */
function buildSystemPrompt(targetLang, { fromImage = false } = {}) {
  const tgt = langName(targetLang, '中文');
  const inputDesc = fromImage ? '图片中的文字内容（先准确 OCR 识别，再判断类型）' : '用户输入的文本';
  return [
    `你是专业的翻译与语言学习助手。请分析${inputDesc}，判断其属于以下三种类型之一，并严格输出一个 JSON 对象（不要输出 Markdown 代码块、不要输出任何额外说明）。`,
    '',
    '类型判断规则：',
    '- "word"：单个外语单词、假名/韩文单字词，或简短固定词组（非完整句子），适合给出词典式讲解。',
    '- "question"：明确的试题/作业题（包含 A/B/C/D 等选项、填空/计算/编程题干、或明确要求求解证明的题目）。注意：普通的日常疑问句（如 "Where is the station?"）属于普通翻译 text，不要当成答题。',
    '- "text"：除以上两类之外的普通句子、段落、对话。',
    '',
    '输出 JSON 结构（字段名必须完全一致）：',
    '1. word 类型：',
    `{"type":"word","original":"单词或词组原文","phonetic":"音标或读音（英文用美式IPA如 /həˈloʊ/，日语用假名）","partOfSpeech":"词性缩写或中文词性","enDef":"英文释义（非英语单词可填简短英文解释或留空字符串）","zhDef":"中文释义","example":"一句例句及其${tgt}翻译"}`,
    '2. question 类型：',
    `{"type":"question","original":"完整题目原文","answer":"正确答案（简洁明确）","analysis":"清晰简明的解题步骤或解析","translation":"题干中${tgt}译文或关键术语翻译（若原文已是${tgt}则填空字符串）"}`,
    '3. text 类型：',
    `{"type":"text","original":"原文（图片输入时为 OCR 出的文字）","translation":"翻译成${tgt}的准确自然译文（专业名词可附注音标）"}`,
    '',
    '如果图片中没有任何文字，返回 {"type":"text","original":"","translation":"未在图片中检测到文字"}。'
  ].join('\n');
}

function buildTextMessages(text, sourceLang, targetLang) {
  const srcDesc = sourceLang && sourceLang !== 'auto'
    ? `源语言指定为「${langName(sourceLang)}」。`
    : '请自动检测源语言。';
  return [
    { role: 'system', content: buildSystemPrompt(targetLang, { fromImage: false }) },
    { role: 'user', content: `${srcDesc}\n请处理以下文本：\n${text}` }
  ];
}

function buildImageMessages(imageDataUrl, sourceLang, targetLang, { isZhipu = false } = {}) {
  const imageUrl = isZhipu
    ? { url: imageDataUrl }
    : { url: imageDataUrl, detail: 'high' };
  const srcDesc = sourceLang && sourceLang !== 'auto'
    ? `图片原文预计为「${langName(sourceLang)}」，如有偏差以实际文字为准。`
    : '请自动识别图片中的文字语言。';
  return [
    { role: 'system', content: buildSystemPrompt(targetLang, { fromImage: true }) },
    {
      role: 'user',
      content: [
        { type: 'image_url', image_url: imageUrl },
        { type: 'text', text: `${srcDesc}\n请识别图片内容并严格按 JSON 格式返回结果。` }
      ]
    }
  ];
}

function normalizePlainText(item) {
  if (item.resultType === 'word') {
    const e = item.extra;
    return [
      [item.source, e.phonetic, e.partOfSpeech].filter(Boolean).join('  '),
      e.zhDef && `释义：${e.zhDef}`,
      e.enDef && `英文：${e.enDef}`,
      e.example && `例句：${e.example}`
    ].filter(Boolean).join('\n');
  }
  if (item.resultType === 'question') {
    const e = item.extra;
    return [
      e.answer && `答案：${e.answer}`,
      e.analysis && `解析：${e.analysis}`,
      item.translation && `译文：${item.translation}`
    ].filter(Boolean).join('\n');
  }
  return item.translation || item.source || '';
}

/**
 * Tolerant parser: handles raw JSON, fenced ```json blocks, or prose-wrapped JSON,
 * and falls back to plain text display if the model does not obey JSON format.
 */
function parseModelResult(content) {
  const raw = String(content || '').trim();
  if (!raw) {
    return { type: 'text', source: '', translation: '', extra: {}, plainText: '' };
  }

  const cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const candidates = [cleaned];
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  }

  let parsed = null;
  for (const c of candidates) {
    try {
      const obj = JSON.parse(c);
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
        parsed = obj;
        break;
      }
    } catch (_) { /* try next candidate */ }
  }

  if (!parsed) {
    const item = { type: 'text', source: '', translation: raw, extra: {}, plainText: raw };
    return item;
  }

  const type = ['word', 'question', 'text'].includes(parsed.type) ? parsed.type : 'text';
  const str = (v) => (typeof v === 'string' ? v.trim() : (v == null ? '' : String(v)));

  if (type === 'word') {
    const extra = {
      phonetic: str(parsed.phonetic),
      partOfSpeech: str(parsed.partOfSpeech),
      enDef: str(parsed.enDef),
      zhDef: str(parsed.zhDef || parsed.translation),
      example: str(parsed.example)
    };
    const item = {
      type: 'word',
      source: str(parsed.original),
      translation: extra.zhDef,
      extra
    };
    return { ...item, plainText: normalizePlainText({ resultType: item.type, source: item.source, translation: item.translation, extra }) };
  }

  if (type === 'question') {
    const extra = {
      answer: str(parsed.answer),
      analysis: str(parsed.analysis)
    };
    const item = {
      type: 'question',
      source: str(parsed.original),
      translation: str(parsed.translation),
      extra
    };
    return { ...item, plainText: normalizePlainText({ resultType: item.type, source: item.source, translation: item.translation, extra }) };
  }

  const item = {
    type: 'text',
    source: str(parsed.original),
    translation: str(parsed.translation || raw),
    extra: {}
  };
  item.plainText = item.translation || item.source;
  return item;
}

function validateConfig(cfg, { vision = false } = {}) {
  const apiKey = (cfg.apiKey || '').trim();
  if (!apiKey || apiKey === '123456789') {
    return '尚未配置有效的 API Key，请打开「设置」填入你的 API Key 后保存。';
  }
  const apiUrl = (cfg.apiUrl || '').trim();
  if (!/^https?:\/\//i.test(apiUrl)) {
    return 'API 地址无效，请在「设置」中填写以 http:// 或 https:// 开头的接口地址。';
  }
  if (vision) {
    const vm = (cfg.visionModel || '').trim();
    if (!vm || vm === 'deepseek-chat') {
      return '当前未配置可用的视觉模型（截图翻译需要支持图片输入的模型）。请在「设置」中填写如 glm-4v-flash、qwen-vl-plus 或 gpt-4o 的视觉模型。';
    }
  } else if (!(cfg.apiModel || '').trim()) {
    return '尚未配置文本模型，请在「设置」中填写文本模型名称（如 glm-4-flash）。';
  }
  return null;
}

function formatApiError(err) {
  if (err && err.response) {
    const status = err.response.status;
    const data = err.response.data || {};
    const providerMsg =
      (data.error && (data.error.message || data.error.msg)) ||
      data.message ||
      data.msg ||
      (typeof data === 'string' ? data.slice(0, 200) : '');
    if (status === 401 || status === 403) {
      return `API 鉴权失败（HTTP ${status}），请检查 API Key 是否正确或有权限。${providerMsg ? ' 服务商返回：' + providerMsg : ''}`;
    }
    if (status === 429) {
      return `请求过于频繁或额度不足（HTTP 429）。${providerMsg ? ' 服务商返回：' + providerMsg : ''}`;
    }
    return `API 请求失败（HTTP ${status}）${providerMsg ? '：' + providerMsg : ''}`;
  }
  if (err && (err.code === 'ECONNABORTED' || /timeout/i.test(err.message || ''))) {
    return 'API 请求超时，请检查网络连接或稍后重试。';
  }
  return `网络请求失败：${(err && err.message) || '未知错误'}`;
}

function createTranslator({ httpPost } = {}) {
  const post = httpPost || ((url, body, opts) => axios.post(url, body, opts));

  async function requestChat(cfg, { messages, vision = false }) {
    const invalid = validateConfig(cfg, { vision });
    if (invalid) return { success: false, error: invalid };

    const apiUrl = cfg.apiUrl.trim();
    const isZhipu = isZhipuEndpoint(apiUrl);
    const model = vision ? cfg.visionModel.trim() : cfg.apiModel.trim();

    const body = { model, messages };
    // Zhipu endpoints reject or behave differently on sampling params for some models; keep defaults there
    if (!isZhipu) {
      body.temperature = 0.1;
    }

    try {
      const resp = await post(apiUrl, body, {
        headers: {
          Authorization: `Bearer ${cfg.apiKey.trim()}`,
          'Content-Type': 'application/json'
        },
        timeout: vision ? 90000 : 60000
      });
      const content = resp && resp.data && resp.data.choices && resp.data.choices[0]
        && resp.data.choices[0].message && resp.data.choices[0].message.content;
      if (!content) {
        return { success: false, error: '服务商返回了空结果，请检查模型名称是否正确或稍后重试。' };
      }
      return { success: true, ...parseModelResult(content) };
    } catch (err) {
      return { success: false, error: formatApiError(err) };
    }
  }

  return {
    async translateText(cfg, { text, sourceLang, targetLang } = {}) {
      const trimmed = String(text || '').trim();
      if (!trimmed) return { success: false, error: '请输入要翻译的文本。' };
      if (trimmed.length > 20000) return { success: false, error: '单次文本过长，请分段翻译（上限 20000 字符）。' };
      return requestChat(cfg, {
        messages: buildTextMessages(trimmed, sourceLang || cfg.sourceLang || 'auto', targetLang || cfg.targetLang || 'zh'),
        vision: false
      });
    },

    async translateImage(cfg, { imageData, sourceLang, targetLang } = {}) {
      if (!imageData || typeof imageData !== 'string') {
        return { success: false, error: '缺少截图图像数据。' };
      }
      const dataUrl = imageData.startsWith('data:')
        ? imageData
        : `data:image/png;base64,${imageData.replace(/^base64,/, '')}`;
      return requestChat(cfg, {
        messages: buildImageMessages(
          dataUrl,
          sourceLang || cfg.sourceLang || 'auto',
          targetLang || cfg.targetLang || 'zh',
          { isZhipu: isZhipuEndpoint(cfg.apiUrl) }
        ),
        vision: true
      });
    }
  };
}

module.exports = {
  DEFAULT_CONFIG,
  LANG_NAMES,
  buildSystemPrompt,
  buildTextMessages,
  buildImageMessages,
  parseModelResult,
  validateConfig,
  formatApiError,
  createTranslator
};
