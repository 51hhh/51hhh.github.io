(function () {
  'use strict';

  var API_BASE = 'https://friends.polar-bear.eu.org';
  var INSIGHTS_ENDPOINT = API_BASE + '/flink-insights';
  var PARSE_ENDPOINT = API_BASE + '/flink/parse';
  var RECHECK_ENDPOINT = API_BASE + '/flink/recheck';
  var EXCLUDED_HOSTS = {
    'polar-bear.eu.org': true,
    'hexo.io': true,
    'puresys.net': true,
    'ruisou121.com': true,
  };

  function normalizeHost(raw) {
    try {
      var h = new URL(String(raw || ''), location.origin).hostname.toLowerCase();
      return h.indexOf('www.') === 0 ? h.slice(4) : h;
    } catch (_) {
      return '';
    }
  }

  function normalizeUrl(raw) {
    if (!raw) return '';
    try {
      var u = new URL(String(raw), location.origin);
      var path = u.pathname.replace(/\/+$/, '');
      return u.protocol.toLowerCase() + '//' + u.host.toLowerCase() + path;
    } catch (_) {
      return String(raw).trim().replace(/\/+$/, '').toLowerCase();
    }
  }

  function safeHttpUrl(raw, fallback) {
    try {
      var u = new URL(String(raw || ''), location.origin);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.href;
      }
    } catch (_) {}
    return fallback || '#';
  }

  function protectAvatars(root) {
    var imgs = root.querySelectorAll('.flink-list-item img');
    imgs.forEach(function (img) {
      img.setAttribute('referrerpolicy', 'no-referrer');
    });
  }

  function fillCommentTextarea(template, tip) {
    function findTextarea() {
      return (
        document.querySelector('#twikoo .el-textarea__inner') ||
        document.querySelector('#post-comment textarea')
      );
    }

    function applyTo(ta) {
      ta.value = template;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      ta.focus();
      if (tip) tip.textContent = '已自动填入 YAML 申请模板，请检查后提交评论';
    }

    var existing = findTextarea();
    if (existing) {
      applyTo(existing);
      return;
    }

    var commentRoot = document.getElementById('post-comment') || document.body;
    var settled = false;
    var observer = new MutationObserver(function () {
      var ta = findTextarea();
      if (ta && !settled) {
        settled = true;
        observer.disconnect();
        clearTimeout(timer);
        applyTo(ta);
      }
    });
    observer.observe(commentRoot, { childList: true, subtree: true });

    var timer = setTimeout(function () {
      if (settled) return;
      settled = true;
      observer.disconnect();
      var ta = findTextarea();
      if (ta) {
        applyTo(ta);
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard
          .writeText(template)
          .then(function () {
            if (tip) tip.textContent = '评论框仍在加载，已将 YAML 模板复制到剪贴板！';
          })
          .catch(function () {
            if (tip) tip.textContent = '评论框加载较慢，请稍候手动复制上方 YAML 模板';
          });
      } else if (tip) {
        tip.textContent = '评论框加载较慢，请稍候手动复制上方 YAML 模板';
      }
    }, 4500);
  }

  function yamlSafeScalar(val) {
    var s = String(val || '')
      .replace(/```/g, '')
      .replace(/[\r\n\x00-\x1f\x7f]+/g, ' ')
      .trim();
    if (!s) return '""';
    if (/[:#\[\]{},&*!|>'"%@`?]/.test(s) || /^[-?]\s/.test(s)) {
      return JSON.stringify(s);
    }
    return s;
  }

  function parseJsonResponse(resp) {
    return resp.text().then(function (txt) {
      var data = null;
      if (txt) {
        try {
          data = JSON.parse(txt);
        } catch (_) {
          data = null;
        }
      }
      return { ok: resp.ok, status: resp.status, data: data, raw: txt };
    });
  }

  function extractErrorMessage(res, fallback) {
    var d = res && res.data;
    if (d) {
      if (typeof d.message === 'string' && d.message) return d.message;
      if (typeof d.detail === 'string' && d.detail) return d.detail;
      if (Array.isArray(d.detail) && d.detail.length) {
        return d.detail
          .map(function (it) {
            return (it && (it.msg || it.message)) || String(it);
          })
          .join('; ');
      }
    }
    return fallback || ('HTTP ' + (res && res.status ? res.status : 'error'));
  }

  function buildYamlTemplate(parsed) {
    var name = yamlSafeScalar((parsed && parsed.name) || '你的站点名称');
    var link = safeHttpUrl(parsed && parsed.link, 'https://你的域名/');
    var avatar = safeHttpUrl(parsed && parsed.avatar, 'https://你的头像链接');
    var descr = yamlSafeScalar((parsed && parsed.descr) || '一句话简介');
    var note = '';
    if (parsed && parsed.backlink_ok && parsed.backlink_page) {
      note = '已在 ' + safeHttpUrl(parsed.backlink_page, link) + ' 添加本站友链，申请互换～\n\n';
    }
    return (
      note +
      '```yaml\n' +
      '- name: ' + name + '\n' +
      '  link: ' + link + '\n' +
      '  avatar: ' + avatar + '\n' +
      '  descr: ' + descr + '\n' +
      '```\n'
    );
  }

  function bindApplyChecklist() {
    var box = document.getElementById('flink-apply-box');
    if (!box || box.dataset.bound) return;
    box.dataset.bound = '1';

    var checks = box.querySelectorAll('input[type="checkbox"]');
    var fillBtn = document.getElementById('flink-fill-yaml-btn');
    var parseBtn = document.getElementById('flink-parse-btn');
    var urlInput = document.getElementById('flink-parse-url');
    var backlinkInput = document.getElementById('flink-parse-backlink');
    var resultEl = document.getElementById('flink-parse-result');
    var tip = document.getElementById('flink-apply-tip');
    var lastParsed = null;

    function updateState() {
      if (!fillBtn) return;
      var allChecked = true;
      checks.forEach(function (c) {
        if (!c.checked) allChecked = false;
      });
      fillBtn.disabled = !allChecked;
      if (tip && !lastParsed) {
        tip.textContent = allChecked
          ? '已确认条件，点击按钮可一键填充模板到下方评论框'
          : '请先勾选以上全部条件';
      }
    }

    checks.forEach(function (c) {
      c.addEventListener('change', updateState);
    });
    updateState();

    if (parseBtn && urlInput) {
      urlInput.addEventListener('input', function () {
        lastParsed = null;
      });
      if (backlinkInput) {
        backlinkInput.addEventListener('input', function () {
          lastParsed = null;
        });
      }
      parseBtn.addEventListener('click', function () {
        var rawUrl = (urlInput.value || '').trim();
        var rawBl = backlinkInput ? (backlinkInput.value || '').trim() : '';
        if (!/^https?:\/\//i.test(rawUrl)) {
          if (resultEl) {
            resultEl.className = 'flink-parse-result is-err';
            resultEl.textContent = '请输入以 http:// 或 https:// 开头的站点地址';
          }
          return;
        }
        lastParsed = null;
        parseBtn.disabled = true;
        parseBtn.textContent = '解析中…';
        if (resultEl) {
          resultEl.className = 'flink-parse-result is-info';
          resultEl.textContent = '正在解析站点元数据并检测回链（约 2~4 秒）…';
        }
        var payload = { url: rawUrl };
        if (rawBl) payload.backlink_url = rawBl;
        if (typeof window.FLINK_GET_TURNSTILE_TOKEN === 'function') {
          var tk = window.FLINK_GET_TURNSTILE_TOKEN();
          if (tk) payload.turnstile_token = tk;
        }

        fetch(PARSE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        })
          .then(parseJsonResponse)
          .then(function (res) {
            if (!res.ok || !res.data) {
              throw new Error(extractErrorMessage(res, 'HTTP ' + res.status));
            }
            lastParsed = res.data;
            if (resultEl) {
              var okText = res.data.backlink_ok
                ? '✅ 已检测到本站回链（' + (res.data.backlink_page || res.data.link) + '）'
                : '⚠️ 暂未检测到 polar-bear.eu.org 回链（建议先添加本站友链再提交）';
              resultEl.className = 'flink-parse-result ' + (res.data.backlink_ok ? 'is-ok' : 'is-warn');
              resultEl.textContent =
                '解析成功：' + res.data.name + ' ｜ ' + (res.data.descr || '无简介') + ' ｜ ' + okText;
            }
            if (res.data.backlink_ok) {
              var c1 = document.getElementById('flink-check-1');
              var c3 = document.getElementById('flink-check-3');
              if (c1) c1.checked = true;
              if (c3) c3.checked = true;
              updateState();
            }
          })
          .catch(function (err) {
            lastParsed = null;
            if (resultEl) {
              resultEl.className = 'flink-parse-result is-err';
              resultEl.textContent = '解析失败：' + (err.message || '请检查链接是否可访问');
            }
          })
          .finally(function () {
            parseBtn.disabled = false;
            parseBtn.textContent = '🔍 自动解析并检测回链';
          });
      });
    }

    if (fillBtn) {
      fillBtn.addEventListener('click', function () {
        var template = buildYamlTemplate(lastParsed);
        var commentSection = document.getElementById('post-comment');
        if (commentSection) {
          commentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        if (tip) tip.textContent = '正在定位评论框并填充模板...';
        fillCommentTextarea(template, tip);
      });
    }
  }

  var REFRESH_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></svg>';
  var CHECK_ICON_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<polyline points="20 6 9 17 4 12"/></svg>';

  var toastTimer = null;
  function showFlinkToast(msg) {
    var el = document.getElementById('flink-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'flink-toast';
      el.className = 'flink-toast';
      document.body.appendChild(el);
    }
    el.textContent = String(msg || '');
    el.classList.add('is-show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove('is-show');
    }, 3600);
  }

  function setRecheckBtnState(btn, state) {
    btn.classList.remove('is-loading', 'is-done');
    if (state === 'loading') {
      btn.classList.add('is-loading');
      btn.innerHTML = REFRESH_ICON_SVG + '<span>检测中…</span>';
    } else if (state === 'done') {
      btn.classList.add('is-done');
      btn.innerHTML = CHECK_ICON_SVG + '<span>转正中</span>';
    } else {
      btn.innerHTML = REFRESH_ICON_SVG + '<span>检测转正</span>';
    }
  }

  function enhancePendingCards(flinkRoot) {
    var pendingCards = flinkRoot.querySelectorAll('.flink-pending-list .flink-list-item');
    pendingCards.forEach(function (card) {
      var anchor = card.querySelector('a[href]');
      if (!anchor || card.dataset.pendingBound) return;
      card.dataset.pendingBound = '1';

      var badge = document.createElement('span');
      badge.className = 'flink-status-badge is-pending';
      badge.textContent = '待回链';
      card.classList.add('has-status-badge', 'has-latest-post');
      card.appendChild(badge);

      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'flink-recheck-btn';
      setRecheckBtnState(btn, 'idle');
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var targetUrl = anchor.getAttribute('href') || '';
        btn.disabled = true;
        setRecheckBtnState(btn, 'loading');

        fetch(RECHECK_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: targetUrl }),
        })
          .then(parseJsonResponse)
          .then(function (res) {
            var msg = extractErrorMessage(res, '检测完成');
            if (res.data && res.data.promoted) {
              badge.className = 'flink-status-badge is-online';
              badge.textContent = '转正中';
              setRecheckBtnState(btn, 'done');
              btn.title = msg;
            } else {
              btn.disabled = false;
              setRecheckBtnState(btn, 'idle');
              btn.title = msg;
            }
            showFlinkToast(msg);
          })
          .catch(function () {
            btn.disabled = false;
            setRecheckBtnState(btn, 'idle');
            showFlinkToast('网络请求失败，请稍后重试');
          });
      });
      card.appendChild(btn);
    });
  }

  function applyCardStatuses(flinkRoot, data) {
    var friends = Array.isArray(data.friends) ? data.friends : [];
    if (!friends.length) return;

    var byNorm = Object.create(null);
    var byHost = Object.create(null);
    friends.forEach(function (f) {
      var norm = f.normalized_link || normalizeUrl(f.link);
      if (norm) byNorm[norm] = f;
      var host = normalizeHost(f.link);
      if (host && !byHost[host]) byHost[host] = f;
    });

    // Strictly scope health badges & offline relocation to main friend pool (.flink-main-list)
    var selector = flinkRoot.querySelector('.flink-main-list')
      ? '.flink-main-list .flink-list-item'
      : '.flink-list-item';
    var cards = Array.prototype.slice.call(flinkRoot.querySelectorAll(selector));
    var offlineCards = [];

    cards.forEach(function (card) {
      var anchor = card.querySelector('a[href]');
      if (!anchor) return;
      var href = anchor.getAttribute('href') || '';
      var host = normalizeHost(href);
      if (!host || EXCLUDED_HOSTS[host]) return;

      var info = byNorm[normalizeUrl(href)] || byHost[host];
      if (!info) return;

      var oldBadge = card.querySelector('.flink-status-badge');
      if (oldBadge) oldBadge.remove();

      var badge = document.createElement('span');
      badge.className = 'flink-status-badge';
      var hasBadge = false;

      if (info.status === 'online') {
        hasBadge = true;
        if (info.error_type === 'waf_403') {
          badge.classList.add('is-waf');
          badge.textContent = '防爬';
          badge.title = '最近定时检测在线（目标站点开启防火墙）';
        } else if (typeof info.latency_ms === 'number') {
          badge.classList.add(info.latency_ms >= 1500 ? 'is-slow' : 'is-online');
          badge.textContent = info.latency_ms + 'ms';
          badge.title = '最近定时检测在线（CI 探测响应 ' + info.latency_ms + 'ms）';
        } else {
          badge.classList.add('is-online');
          badge.textContent = '在线';
        }
      } else if (info.status === 'warning') {
        hasBadge = true;
        badge.classList.add('is-warning');
        badge.textContent = '访问异常';
        badge.title = '连续 ' + (Number(info.fail_count) || 1) + ' 次定时检测异常（' + (info.error_type || 'unknown') + '）';
      } else if (info.status === 'offline') {
        hasBadge = true;
        badge.classList.add('is-offline');
        badge.textContent = '失联';
        badge.title = '连续 ' + (Number(info.fail_count) || 3) + ' 次无法访问（' + (info.error_type || 'unknown') + '）';
        card.classList.add('flink-offline');
        offlineCards.push(card);
      }

      if (hasBadge) {
        card.classList.add('has-status-badge');
        card.appendChild(badge);
      }

      if (info.status !== 'offline' && info.latest_post && info.latest_post.title) {
        var oldLatest = card.querySelector('.flink-latest-post');
        if (!oldLatest) {
          var latest = document.createElement('a');
          latest.className = 'flink-latest-post';
          latest.href = safeHttpUrl(info.latest_post.link, safeHttpUrl(href, '#'));
          latest.target = '_blank';
          latest.rel = 'noopener noreferrer';
          var shortDate = info.latest_post.date ? String(info.latest_post.date).slice(5) : '';
          latest.textContent = '最新：' + info.latest_post.title + (shortDate ? ' · ' + shortDate : '');
          latest.title = info.latest_post.title;
          card.classList.add('has-latest-post');
          card.appendChild(latest);
        }
      }
    });

    if (offlineCards.length > 0 && !document.getElementById('flink-offline-section')) {
      var heading = document.createElement('h2');
      heading.id = 'flink-offline-section';
      heading.textContent = '失联友链 (' + offlineCards.length + ')';

      var desc = document.createElement('div');
      desc.className = 'flink-desc';
      desc.textContent = '以下站点连续多次检测无法访问，已按原序暂移至此；恢复访问后将自动归位';

      var list = document.createElement('div');
      list.className = 'flink-list flink-offline-list';
      offlineCards.forEach(function (card) {
        list.appendChild(card);
      });

      var frag = document.createDocumentFragment();
      frag.appendChild(heading);
      frag.appendChild(desc);
      frag.appendChild(list);

      var anchorList =
        flinkRoot.querySelector('.flink-pending-list') ||
        flinkRoot.querySelector('.flink-main-list');
      if (anchorList && anchorList.parentNode === flinkRoot) {
        flinkRoot.insertBefore(frag, anchorList.nextSibling);
      } else {
        flinkRoot.appendChild(frag);
      }
    }
  }

  function enhanceLinkPage() {
    var flinkRoot = document.querySelector('#article-container .flink');
    if (!flinkRoot || flinkRoot.dataset.flinkEnhanced) return;
    flinkRoot.dataset.flinkEnhanced = '1';

    protectAvatars(flinkRoot);
    enhancePendingCards(flinkRoot);
    bindApplyChecklist();

    fetch(INSIGHTS_ENDPOINT, { cache: 'default' })
      .then(function (resp) {
        if (!resp.ok) throw new Error('HTTP ' + resp.status);
        return resp.json();
      })
      .then(function (data) {
        if (!flinkRoot.isConnected) return;
        if (!data || !Array.isArray(data.friends)) return;
        applyCardStatuses(flinkRoot, data);
      })
      .catch(function (err) {
        console.warn('[flink-enhance] failed to load insights:', err);
      });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', enhanceLinkPage);
  } else {
    enhanceLinkPage();
  }
  document.addEventListener('pjax:complete', enhanceLinkPage);
})();
