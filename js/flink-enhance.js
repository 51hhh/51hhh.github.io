(function () {
  'use strict';

  var API_ENDPOINT = 'https://friends.polar-bear.eu.org/flink-insights';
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
    // Only add no-referrer to reduce hotlink 403s; keep Butterfly's native error/loading fallback.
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
      if (tip) tip.textContent = '已自动填入 YAML 申请模板，请修改后提交评论';
    }

    var existing = findTextarea();
    if (existing) {
      applyTo(existing);
      return;
    }

    // Butterfly uses comments.lazyload: wait briefly for Twikoo to mount after scrolling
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

  function bindApplyChecklist() {
    var box = document.getElementById('flink-apply-box');
    if (!box || box.dataset.bound) return;
    box.dataset.bound = '1';

    var checks = box.querySelectorAll('input[type="checkbox"]');
    var btn = document.getElementById('flink-fill-yaml-btn');
    var tip = document.getElementById('flink-apply-tip');
    if (!btn) return;

    function updateState() {
      var allChecked = true;
      checks.forEach(function (c) {
        if (!c.checked) allChecked = false;
      });
      btn.disabled = !allChecked;
      if (tip) {
        tip.textContent = allChecked
          ? '已确认条件，点击按钮可一键填充模板到下方评论框'
          : '请先勾选以上全部条件';
      }
    }

    checks.forEach(function (c) {
      c.addEventListener('change', updateState);
    });
    updateState();

    btn.addEventListener('click', function () {
      var template =
        '```yaml\n' +
        '- name: 你的站点名称\n' +
        '  link: https://你的域名/\n' +
        '  avatar: https://你的头像链接\n' +
        '  descr: 一句话简介\n' +
        '```\n';
      var commentSection = document.getElementById('post-comment');
      if (commentSection) {
        commentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      if (tip) tip.textContent = '正在定位评论框并填充模板...';
      fillCommentTextarea(template, tip);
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

    var cards = Array.prototype.slice.call(flinkRoot.querySelectorAll('.flink-list-item'));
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

    // Move offline cards to a dedicated uncollapsed section at the bottom, preserving original order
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

      flinkRoot.appendChild(heading);
      flinkRoot.appendChild(desc);
      flinkRoot.appendChild(list);
    }
  }

  function enhanceLinkPage() {
    var flinkRoot = document.querySelector('#article-container .flink');
    if (!flinkRoot || flinkRoot.dataset.flinkEnhanced) return;
    flinkRoot.dataset.flinkEnhanced = '1';

    protectAvatars(flinkRoot);
    bindApplyChecklist();

    fetch(API_ENDPOINT, { cache: 'default' })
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
