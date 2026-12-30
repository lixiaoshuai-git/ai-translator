/**
 * Shared structured result renderer used by BOTH the main window (text input)
 * and the screenshot result popup, so word / question / text look identical.
 *
 * Exposes window.ResultRenderer:
 *   render(container, data) -> plainText string (for copy / TTS / history)
 */
(function () {
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function buildPlainText(data) {
    if (data.plainText) return data.plainText;
    const e = data.extra || {};
    const type = data.type || data.resultType || 'text';
    if (type === 'word') {
      return [
        [data.source, e.phonetic, e.partOfSpeech].filter(Boolean).join('  '),
        e.zhDef && '释义：' + e.zhDef,
        e.enDef && '英文：' + e.enDef,
        e.example && '例句：' + e.example
      ].filter(Boolean).join('\n');
    }
    if (type === 'question') {
      return [
        e.answer && '答案：' + e.answer,
        e.analysis && '解析：' + e.analysis,
        data.translation && '译文：' + data.translation
      ].filter(Boolean).join('\n');
    }
    return data.translation || data.source || '';
  }

  function render(container, data) {
    if (!container || !data) return '';
    const type = data.type || data.resultType || 'text';
    const e = data.extra || {};
    const source = data.source || '';
    const translation = data.translation || '';
    const parts = [];

    if (type === 'word') {
      parts.push('<div style="margin-bottom:10px;">');
      parts.push('<div style="font-size:20px;font-weight:700;color:#e8e8e8;line-height:1.3;">' + esc(source) + '</div>');
      const sub = [e.phonetic, e.partOfSpeech].filter(Boolean).join('  ·  ');
      if (sub) {
        parts.push('<div style="color:#a78bfa;font-size:13px;margin-top:4px;">' + esc(sub) + '</div>');
      }
      parts.push('</div>');

      if (e.zhDef) {
        parts.push('<div style="margin-bottom:6px;line-height:1.6;"><span style="color:#888;font-size:12px;margin-right:6px;">释义</span><span style="color:#e8e8e8;">' + esc(e.zhDef) + '</span></div>');
      }
      if (e.enDef) {
        parts.push('<div style="margin-bottom:8px;line-height:1.6;color:#bbb;font-size:13px;"><span style="color:#888;font-size:12px;margin-right:6px;">EN</span>' + esc(e.enDef) + '</div>');
      }
      if (e.example) {
        parts.push('<div style="color:#aaa;font-size:13px;border-top:1px dashed rgba(255,255,255,0.14);padding-top:8px;margin-top:8px;white-space:pre-wrap;line-height:1.6;">' + esc(e.example) + '</div>');
      }
      container.style.whiteSpace = 'normal';
    } else if (type === 'question') {
      if (source) {
        parts.push('<div style="color:#999;font-size:12px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.1);white-space:pre-wrap;line-height:1.6;">' + esc(source) + '</div>');
      }
      if (e.answer) {
        parts.push('<div style="color:#34d399;font-weight:700;margin-bottom:6px;line-height:1.6;">答案：' + esc(e.answer) + '</div>');
      }
      if (e.analysis) {
        parts.push('<div style="color:#fbbf24;margin-bottom:8px;white-space:pre-wrap;line-height:1.6;font-size:13px;">' + esc(e.analysis) + '</div>');
      }
      if (translation) {
        parts.push('<div style="color:#bbb;font-size:13px;border-top:1px dashed rgba(255,255,255,0.14);padding-top:8px;white-space:pre-wrap;line-height:1.6;">' + esc(translation) + '</div>');
      }
      container.style.whiteSpace = 'normal';
    } else {
      container.style.whiteSpace = 'pre-wrap';
      if (source && source !== translation) {
        parts.push('<div style="color:#888;font-size:12px;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid rgba(255,255,255,0.08);white-space:pre-wrap;line-height:1.6;">' + esc(source) + '</div>');
      }
      parts.push('<div style="color:#e8e8e8;line-height:1.65;">' + esc(translation) + '</div>');
    }

    container.innerHTML = parts.join('') || '<span style="color:#888;">暂无结果</span>';
    container.classList.add('fade-in');
    return buildPlainText(data);
  }

  window.ResultRenderer = { render, esc };
})();
