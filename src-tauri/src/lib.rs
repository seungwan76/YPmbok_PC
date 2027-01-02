pub mod api;
pub mod dialogs;
pub mod folder_browser;
pub mod gemini;
pub mod pdf_extract;
pub mod state;
pub mod telemetry;
pub mod ypmd;

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::path::PathBuf;
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};

static YPMIND_WINDOW_COUNTER: AtomicUsize = AtomicUsize::new(1);

fn active_ypmind_labels() -> &'static Mutex<HashSet<String>> {
    static SET: OnceLock<Mutex<HashSet<String>>> = OnceLock::new();
    SET.get_or_init(|| Mutex::new(HashSet::new()))
}

fn is_ypmind_label(label: &str) -> bool {
    label == "ypmind" || label.starts_with("ypmind-")
}

fn reload_all_ypmind_windows(app: &AppHandle) {
    for (label, win) in app.webview_windows() {
        if is_ypmind_label(&label) {
            let _ = win.eval("window.location.reload();");
        }
    }
}
use std::sync::Arc;
use tauri::{
    webview::DownloadEvent, AppHandle, Manager, RunEvent, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tokio::sync::oneshot;

use crate::dialogs::{
    open_folder_in_explorer, pick_folder_dialog, reveal_file_in_explorer, show_save_file_dialog,
    FileFilter,
};
use crate::state::{AppState, APP_VERSION};

// Weekly Scrum replaced with YPmind (opens dedicated singleton window per Option B).
const NAV_ITEMS: &[(&str, &str, &str)] = &[
    ("nav_home", "Home (Launcher)", "index.html"),
    ("nav_dashboard", "Dashboard", "dashboard.html"),
    ("nav_gantt", "Gantt Chart", "gantt.html"),
    ("nav_ypmind", "YPmind", "ypmind"),
    ("nav_ypmd", "YPmd", "ypmd"),
    ("nav_flow", "Weekly Flow", "flow.html"),
    ("nav_calender", "Calendar", "calender.html"),
    ("nav_glist", "Group List", "glist.html"),
    ("nav_memo", "Memo", "memo.html"),
    ("nav_gantt_simple", "Gantt (Simple)", "gantt_simple.html"),
    ("nav_flow2", "Weekly Flow2", "flow2.html"),
    ("nav_list", "List", "list.html"),
    ("nav_vv", "V&V Tracking", "v_v.html"),
];

/// Folder that contains `YPmbok.exe` in release builds,
/// or the project working directory in debug/dev builds.
fn resolve_default_data_dir() -> PathBuf {
    #[cfg(not(debug_assertions))]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(parent) = exe.parent() {
                return parent.to_path_buf();
            }
        }
    }
    std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."))
}

/// WebView2 profile folder placed next to `YPmbok.exe` (per approved decision #2).
fn resolve_webview_data_dir() -> Option<PathBuf> {
    let dir = resolve_default_data_dir().join("YPmbok_Manager_Profile");
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

fn current_session_id() -> &'static str {
    static SID: OnceLock<String> = OnceLock::new();
    SID.get_or_init(|| {
        let nanos = chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0);
        format!("{}-{}", std::process::id(), nanos)
    })
}

/// Unified single init script: sets both `__PMBOK_API_BASE__` and `__YPMIND_API_BASE__`,
/// clears unsaved PMBOK localStorage caches once per new YPmbok.exe launch (preserving them
/// across page switches while running), patches `fetch` and `sendBeacon` ONCE, exposes
/// `window.__YPMBOK_OPEN_YPMIND__`, `window.__PMBOK_SAVE_FILE__`, `window.__PMBOK_SAVE_DATA_URL__`,
/// and binds View shortcuts.
fn build_init_script(api_base: &str, bind_pmbok_shortcuts: bool) -> String {
    let encoded = serde_json::to_string(api_base).unwrap_or_else(|_| "\"\"".to_string());
    let encoded_sid =
        serde_json::to_string(current_session_id()).unwrap_or_else(|_| "\"\"".to_string());
    let shortcuts_flag = if bind_pmbok_shortcuts { "true" } else { "false" };
    let nav_items_json = serde_json::to_string(
        &NAV_ITEMS
            .iter()
            .map(|(id, label, page)| json!({ "id": id, "label": label, "page": page }))
            .collect::<Vec<_>>(),
    )
    .unwrap_or_else(|_| "[]".to_string());
    format!(
        r##"(function() {{
  const apiBase = {encoded};
  const sessionId = {encoded_sid};
  window.__PMBOK_API_BASE__ = apiBase;
  window.__YPMIND_API_BASE__ = apiBase;
  window.__YPMBOK_SESSION_ID__ = sessionId;

  const UNSAVED_CACHE_KEYS = [
    'weekly_flow_default', 'weekly_flow_hash', 'weekly_flow_dirty',
    'weekly_flow2_default', 'weekly_flow2_hash', 'weekly_flow2_dirty',
    'gantt_default', 'gantt_hash', 'gantt_dirty',
    'gantt_simple_default', 'gantt_simple_hash', 'gantt_simple_dirty',
    'calender_data', 'calender_hash', 'calender_sticky_data', 'calender_sticky_hash',
    'wcalender_data', 'wcalender_hash',
    'memo_data', 'memo_hash',
    'listData', 'list_hash',
    'grouped-list-v4', 'glist_hash',
    'vv_data', 'vv_hash',
    'index_order_data', 'index_order_hash',
  ];

  window.__YPMBOK_CLEAR_SESSION_CACHE__ = function() {{
    try {{
      for (const k of UNSAVED_CACHE_KEYS) {{
        localStorage.removeItem(k);
      }}
    }} catch (_e) {{}}
  }};

  try {{
    const prevSid = localStorage.getItem('__ypmbok_session_id__');
    if (prevSid !== sessionId) {{
      window.__YPMBOK_CLEAR_SESSION_CACHE__();
      localStorage.setItem('__ypmbok_session_id__', sessionId);
    }}
  }} catch (_e) {{}}

  function getTauriInvoke() {{
    return (
      (window.__TAURI__ && window.__TAURI__.core && window.__TAURI__.core.invoke) ||
      (window.__TAURI_INTERNALS__ && window.__TAURI_INTERNALS__.invoke) ||
      null
    );
  }}

  if (apiBase && !window.__YPMBOK_FETCH_PATCHED__) {{
    window.__YPMBOK_FETCH_PATCHED__ = true;
    const origFetch = window.fetch.bind(window);
    function shouldProxy(urlObj) {{
      if (urlObj.origin !== window.location.origin) return false;
      const p = urlObj.pathname || '';
      return (
        p.startsWith('/api/') ||
        p === '/save_calendar' ||
        p === '/save_calendar_sticky' ||
        p === '/save_wcalendar' ||
        p.endsWith('.json')
      );
    }}

    window.fetch = function(input, init) {{
      try {{
        const rawUrl =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : input && input.url
                ? input.url
                : '';
        if (rawUrl) {{
          const resolved = new URL(rawUrl, window.location.href);
          if (shouldProxy(resolved)) {{
            const target = apiBase + resolved.pathname + resolved.search;
            if (input instanceof Request) {{
              return origFetch(new Request(target, input), init);
            }}
            return origFetch(target, init);
          }}
        }}
      }} catch (_e) {{}}
      return origFetch(input, init);
    }};

    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {{
      const origBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = function(url, data) {{
        try {{
          const raw = typeof url === 'string' ? url : url.toString();
          const resolved = new URL(raw, window.location.href);
          if (shouldProxy(resolved)) {{
            return origBeacon(apiBase + resolved.pathname + resolved.search, data);
          }}
        }} catch (_e) {{}}
        return origBeacon(url, data);
      }};
    }}
  }}

  window.__YPMBOK_OPEN_YPMIND__ = function() {{
    const invoke = getTauriInvoke();
    if (invoke) {{
      return invoke('open_ypmind_window');
    }}
    window.location.href = 'ypmind.html';
    return null;
  }};

  window.__YPMBOK_OPEN_YPMD__ = function() {{
    const invoke = getTauriInvoke();
    if (invoke) {{
      return invoke('open_ypmd_window');
    }}
    window.location.href = 'ypmd.html';
    return null;
  }};

  window.__PMBOK_SAVE_FILE__ = async function(defaultFilename, textContent, filterName, extensions) {{
    const invoke = getTauriInvoke();
    if (!invoke) return null;
    return await invoke('desktop_save_file', {{
      request: {{
        defaultFilename: String(defaultFilename || 'export.json'),
        title: '파일 저장',
        textContent: String(textContent ?? ''),
        filters: filterName && Array.isArray(extensions) && extensions.length > 0
          ? [{{ name: filterName, extensions: extensions }}]
          : [{{ name: 'JSON Files', extensions: ['json'] }}]
      }}
    }});
  }};

  window.__PMBOK_SAVE_DATA_URL__ = async function(defaultFilename, dataUrl, filterName, extensions) {{
    const invoke = getTauriInvoke();
    if (!invoke) return null;
    return await invoke('desktop_save_file', {{
      request: {{
        defaultFilename: String(defaultFilename || 'export.png'),
        title: '파일 저장',
        dataUrl: String(dataUrl ?? ''),
        filters: filterName && Array.isArray(extensions) && extensions.length > 0
          ? [{{ name: filterName, extensions: extensions }}]
          : [{{ name: 'PNG Image', extensions: ['png'] }}]
      }}
    }});
  }};

  if ({shortcuts_flag} && !window.__PMBOK_SHORTCUTS_BOUND__) {{
    window.__PMBOK_SHORTCUTS_BOUND__ = true;
    function invokeViewAction(action) {{
      try {{
        const invoke = getTauriInvoke();
        if (invoke) invoke('view_action', {{ action: action }});
      }} catch (_e) {{}}
    }}

    window.addEventListener(
      'keydown',
      function(e) {{
        const ctrlOrCmd = e.ctrlKey || e.metaKey;
        const key = e.key || '';
        if (!ctrlOrCmd && key !== 'F5' && key !== 'F11' && key !== 'F12') return;
        const code = e.code || '';

        if (!ctrlOrCmd && !e.altKey && !e.shiftKey && key === 'F11') {{
          if (e.repeat) return;
          e.preventDefault();
          e.stopPropagation();
          invokeViewAction('view_fullscreen');
          return;
        }}
        if (!ctrlOrCmd && !e.altKey && key === 'F5') {{
          e.preventDefault();
          e.stopPropagation();
          invokeViewAction('view_reload');
          return;
        }}
        if (!ctrlOrCmd && !e.altKey && !e.shiftKey && key === 'F12') {{
          if (e.repeat) return;
          e.preventDefault();
          e.stopPropagation();
          invokeViewAction('view_devtools');
          return;
        }}
        if (ctrlOrCmd && !e.altKey) {{
          if (code === 'Digit0' || code === 'Numpad0' || key === '0') {{
            e.preventDefault();
            e.stopPropagation();
            invokeViewAction('view_zoom_reset');
            return;
          }}
          if (code === 'Equal' || code === 'NumpadAdd' || key === '=' || key === '+') {{
            e.preventDefault();
            e.stopPropagation();
            invokeViewAction('view_zoom_in');
            return;
          }}
          if (code === 'Minus' || code === 'NumpadSubtract' || key === '-' || key === '_') {{
            e.preventDefault();
            e.stopPropagation();
            invokeViewAction('view_zoom_out');
            return;
          }}
        }}
      }},
      true
    );
  }}

  if ({shortcuts_flag} && !window.__YPMBOK_MENUBAR_INIT__) {{
    window.__YPMBOK_MENUBAR_INIT__ = true;
    const NAV_ITEMS = {nav_items_json};

    function invokeMenuAction(action) {{
      try {{
        const invoke = getTauriInvoke();
        if (invoke) invoke('menu_action', {{ action: action }});
      }} catch (_e) {{}}
    }}

    function isHomePage() {{
      const p = (window.location.pathname || '').toLowerCase();
      return p === '/' || p === '' || p.endsWith('/index.html') || p === 'index.html';
    }}

    function getPageFlags() {{
      const p = (window.location.pathname || '').toLowerCase();
      const isVhBody =
        p.endsWith('/flow.html') || p === 'flow.html' ||
        p.endsWith('/flow2.html') || p === 'flow2.html' ||
        p.endsWith('/glist.html') || p === 'glist.html';
      return {{ isHome: isHomePage(), isVhBody: isVhBody }};
    }}

    const MENUBAR_CSS = `
html.ypmbok-has-menubar {{
  padding-top: 28px !important;
  box-sizing: border-box !important;
  scroll-padding-top: 28px !important;
}}
html.ypmbok-has-menubar body {{
  box-sizing: border-box !important;
}}
html.ypmbok-has-menubar[data-ypmbok-home="1"] body {{
  min-height: calc(100vh - 28px) !important;
}}
html.ypmbok-has-menubar[data-ypmbok-vh-body="1"] body {{
  height: calc(100vh - 28px) !important;
  min-height: calc(100vh - 28px) !important;
}}
html.ypmbok-has-menubar body.fixed {{
  top: 28px !important;
  height: calc(100vh - 28px) !important;
}}
html.ypmbok-has-menubar body.h-screen,
html.ypmbok-has-menubar body > .h-screen {{
  height: calc(100vh - 28px) !important;
}}
#ypmbok-menubar {{
  position: fixed !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  height: 28px !important;
  z-index: 2147483640 !important;
  display: flex !important;
  align-items: center !important;
  padding: 0 4px !important;
  margin: 0 !important;
  background: #1f1f1f !important;
  border-bottom: 1px solid #2f2f2f !important;
  color: #e5e7eb !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Malgun Gothic", sans-serif !important;
  font-size: 12.5px !important;
  font-weight: 400 !important;
  line-height: 1 !important;
  user-select: none !important;
  -webkit-user-select: none !important;
  box-sizing: border-box !important;
}}
#ypmbok-menubar *,
#ypmbok-menubar *::before,
#ypmbok-menubar *::after {{
  box-sizing: border-box !important;
}}
#ypmbok-menubar .ym-menu {{
  position: relative !important;
  display: flex !important;
  align-items: center !important;
  height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
}}
#ypmbok-menubar .ym-trigger {{
  appearance: none !important;
  -webkit-appearance: none !important;
  display: inline-flex !important;
  align-items: center !important;
  height: 22px !important;
  padding: 0 8px !important;
  margin: 0 1px !important;
  border: none !important;
  border-radius: 3px !important;
  background: transparent !important;
  color: #e5e7eb !important;
  font-family: inherit !important;
  font-size: 12.5px !important;
  font-weight: 400 !important;
  line-height: 1 !important;
  letter-spacing: 0 !important;
  text-transform: none !important;
  cursor: default !important;
  outline: none !important;
  box-shadow: none !important;
}}
#ypmbok-menubar .ym-trigger:hover,
#ypmbok-menubar .ym-menu.open .ym-trigger {{
  background: #333333 !important;
  color: #ffffff !important;
}}
#ypmbok-menubar .ym-dropdown {{
  display: none !important;
  position: absolute !important;
  top: calc(100% + 1px) !important;
  left: 0 !important;
  min-width: 215px !important;
  padding: 4px !important;
  margin: 0 !important;
  background: #252526 !important;
  border: 1px solid #3c3c3c !important;
  border-radius: 5px !important;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45) !important;
  z-index: 2147483641 !important;
}}
#ypmbok-menubar .ym-menu.open .ym-dropdown {{
  display: block !important;
}}
#ypmbok-menubar .ym-item {{
  appearance: none !important;
  -webkit-appearance: none !important;
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  gap: 20px !important;
  width: 100% !important;
  padding: 6px 10px !important;
  margin: 0 !important;
  border: none !important;
  border-radius: 3px !important;
  background: transparent !important;
  color: #e5e7eb !important;
  font-family: inherit !important;
  font-size: 12.5px !important;
  font-weight: 400 !important;
  line-height: 1.2 !important;
  text-align: left !important;
  text-transform: none !important;
  white-space: nowrap !important;
  cursor: default !important;
  outline: none !important;
  box-shadow: none !important;
}}
#ypmbok-menubar .ym-item:hover,
#ypmbok-menubar .ym-item:focus-visible {{
  background: #094771 !important;
  color: #ffffff !important;
}}
#ypmbok-menubar .ym-shortcut {{
  color: #9ca3af !important;
  font-size: 11px !important;
}}
#ypmbok-menubar .ym-item:hover .ym-shortcut {{
  color: #e5e7eb !important;
}}
#ypmbok-menubar .ym-sep {{
  height: 1px !important;
  margin: 4px 6px !important;
  padding: 0 !important;
  background: #3c3c3c !important;
  border: none !important;
}}
#ypmbok-menubar-home {{
  appearance: none !important;
  -webkit-appearance: none !important;
  margin: 0 2px 0 auto !important;
  padding: 0 !important;
  width: 28px !important;
  height: 22px !important;
  display: inline-flex !important;
  align-items: center !important;
  justify-content: center !important;
  border: none !important;
  border-radius: 3px !important;
  background: transparent !important;
  color: #ffffff !important;
  cursor: pointer !important;
  outline: none !important;
  box-shadow: none !important;
}}
#ypmbok-menubar-home:hover,
#ypmbok-menubar-home:focus-visible {{
  background: rgba(255, 255, 255, 0.14) !important;
}}
#ypmbok-menubar-home:active {{
  background: rgba(255, 255, 255, 0.22) !important;
}}
#ypmbok-menubar-home svg {{
  width: 15px !important;
  height: 15px !important;
  display: block !important;
  stroke: #ffffff !important;
  fill: none !important;
}}
@media print {{
  #ypmbok-menubar {{ display: none !important; }}
  html.ypmbok-has-menubar {{ padding-top: 0 !important; scroll-padding-top: 0 !important; }}
  html.ypmbok-has-menubar[data-ypmbok-home="1"] body,
  html.ypmbok-has-menubar[data-ypmbok-vh-body="1"] body,
  html.ypmbok-has-menubar body.fixed,
  html.ypmbok-has-menubar body.h-screen,
  html.ypmbok-has-menubar body > .h-screen {{
    top: 0 !important;
    height: auto !important;
    min-height: 0 !important;
  }}
}}
`;

    function applyRootStyle() {{
      const root = document.documentElement;
      if (!root) return false;
      root.classList.add('ypmbok-has-menubar');
      const flags = getPageFlags();
      if (flags.isHome) root.setAttribute('data-ypmbok-home', '1');
      if (flags.isVhBody) root.setAttribute('data-ypmbok-vh-body', '1');
      if (!document.getElementById('ypmbok-menubar-style')) {{
        const style = document.createElement('style');
        style.id = 'ypmbok-menubar-style';
        style.textContent = MENUBAR_CSS;
        (document.head || root).appendChild(style);
      }}
      return true;
    }}

    function readLocalNavOrder() {{
      try {{
        const raw = localStorage.getItem('index_order_data');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : null;
      }} catch (_e) {{
        return null;
      }}
    }}

    function buildOrderedNavEntries(orderIds) {{
      const homeItem = NAV_ITEMS.find(function(it) {{ return it.id === 'nav_home'; }});
      const appItems = NAV_ITEMS.filter(function(it) {{ return it.id !== 'nav_home'; }});
      const byShortId = new Map();
      appItems.forEach(function(it) {{
        byShortId.set(it.id.replace(/^nav_/, ''), it);
        byShortId.set(it.id, it);
      }});

      const orderedApps = [];
      const seen = new Set();
      if (Array.isArray(orderIds)) {{
        orderIds.forEach(function(rawId) {{
          const key = rawId === 'wscrum' ? 'ypmind' : String(rawId || '');
          const found = byShortId.get(key);
          if (found && !seen.has(found.id)) {{
            seen.add(found.id);
            orderedApps.push(found);
          }}
        }});
      }}
      appItems.forEach(function(it) {{
        if (!seen.has(it.id)) {{
          seen.add(it.id);
          orderedApps.push(it);
        }}
      }});

      const entries = [];
      if (homeItem) {{
        entries.push({{ id: homeItem.id, label: homeItem.label }});
        entries.push({{ sep: true }});
      }}
      orderedApps.forEach(function(it) {{
        entries.push({{ id: it.id, label: it.label }});
      }});
      return entries;
    }}

    function buildMenuData(navOrderIds) {{
      return [
        {{ key: 'nav', title: 'Navigation', items: buildOrderedNavEntries(navOrderIds) }},
        {{
          key: 'data',
          title: 'Data',
          items: [
            {{ id: 'data_open', label: 'Open Data Folder' }},
            {{ id: 'data_change', label: 'Change Data Folder...' }},
            {{ id: 'data_reset', label: 'Reset to Default Folder' }},
          ],
        }},
        {{
          key: 'view',
          title: 'View',
          items: [
            {{ id: 'view_reload', label: 'Reload', shortcut: 'F5' }},
            {{ id: 'view_devtools', label: 'Toggle DevTools', shortcut: 'F12' }},
            {{ sep: true }},
            {{ id: 'view_zoom_reset', label: 'Actual Size', shortcut: 'Ctrl+0' }},
            {{ id: 'view_zoom_in', label: 'Zoom In', shortcut: 'Ctrl+=' }},
            {{ id: 'view_zoom_out', label: 'Zoom Out', shortcut: 'Ctrl+-' }},
            {{ sep: true }},
            {{ id: 'view_fullscreen', label: 'Toggle Full Screen', shortcut: 'F11' }},
            {{ sep: true }},
            {{ id: 'view_export_telemetry', label: 'Export Telemetry Snapshot' }},
          ],
        }},
      ];
    }}

    function mountMenubar() {{
      applyRootStyle();
      if (!document.body || document.getElementById('ypmbok-menubar')) return;

      const bar = document.createElement('div');
      bar.id = 'ypmbok-menubar';
      bar.setAttribute('role', 'menubar');

      const menuEls = [];
      let navDropdownEl = null;
      function closeAll() {{
        for (const el of menuEls) el.classList.remove('open');
      }}
      function anyOpen() {{
        return menuEls.some(function(el) {{ return el.classList.contains('open'); }});
      }}

      function fillDropdown(dropdown, items) {{
        dropdown.innerHTML = '';
        items.forEach(function(entry) {{
          if (entry.sep) {{
            const sep = document.createElement('div');
            sep.className = 'ym-sep';
            dropdown.appendChild(sep);
            return;
          }}
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ym-item';
          btn.setAttribute('role', 'menuitem');

          const labelSpan = document.createElement('span');
          labelSpan.textContent = entry.label;
          btn.appendChild(labelSpan);

          if (entry.shortcut) {{
            const sc = document.createElement('span');
            sc.className = 'ym-shortcut';
            sc.textContent = entry.shortcut;
            btn.appendChild(sc);
          }}

          btn.addEventListener('click', function(ev) {{
            ev.stopPropagation();
            closeAll();
            if (entry.id === 'nav_home' && isHomePage()) return;
            invokeMenuAction(entry.id);
          }});
          dropdown.appendChild(btn);
        }});
      }}

      function refreshNavDropdown(orderIds) {{
        if (!navDropdownEl) return;
        fillDropdown(navDropdownEl, buildOrderedNavEntries(orderIds));
      }}

      const initialOrder = readLocalNavOrder();
      buildMenuData(initialOrder).forEach(function(group) {{
        const wrap = document.createElement('div');
        wrap.className = 'ym-menu';

        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'ym-trigger';
        trigger.textContent = group.title;
        trigger.setAttribute('role', 'menuitem');
        trigger.setAttribute('aria-haspopup', 'true');

        const dropdown = document.createElement('div');
        dropdown.className = 'ym-dropdown';
        dropdown.setAttribute('role', 'menu');
        fillDropdown(dropdown, group.items);
        if (group.key === 'nav') navDropdownEl = dropdown;

        trigger.addEventListener('click', function(ev) {{
          ev.stopPropagation();
          const wasOpen = wrap.classList.contains('open');
          closeAll();
          if (!wasOpen) {{
            if (group.key === 'nav') {{
              const latest = readLocalNavOrder();
              if (latest) refreshNavDropdown(latest);
            }}
            wrap.classList.add('open');
          }}
        }});
        trigger.addEventListener('mouseenter', function() {{
          if (anyOpen() && !wrap.classList.contains('open')) {{
            closeAll();
            if (group.key === 'nav') {{
              const latest = readLocalNavOrder();
              if (latest) refreshNavDropdown(latest);
            }}
            wrap.classList.add('open');
          }}
        }});

        wrap.appendChild(trigger);
        wrap.appendChild(dropdown);
        menuEls.push(wrap);
        bar.appendChild(wrap);
      }});

      if (!initialOrder) {{
        fetch('/index.json?_t=' + Date.now(), {{ cache: 'no-store' }})
          .then(function(res) {{ return res.ok ? res.json() : null; }})
          .then(function(data) {{
            if (Array.isArray(data) && !readLocalNavOrder()) {{
              refreshNavDropdown(data);
            }}
          }})
          .catch(function() {{}});
      }}

      window.addEventListener('ypmbok-nav-order-changed', function(ev) {{
        if (Array.isArray(ev.detail)) refreshNavDropdown(ev.detail);
      }});
      window.addEventListener('storage', function(ev) {{
        if (ev.key === 'index_order_data') {{
          refreshNavDropdown(readLocalNavOrder());
        }}
      }});

      const homeBtn = document.createElement('button');
      homeBtn.id = 'ypmbok-menubar-home';
      homeBtn.type = 'button';
      homeBtn.title = 'Home (Launcher)';
      homeBtn.setAttribute('aria-label', 'Home (Launcher)');
      homeBtn.innerHTML =
        '<svg viewBox="0 0 24 24" stroke="#ffffff" fill="none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
        '<path d="M3 10.5L12 3l9 7.5"></path>' +
        '<path d="M5.5 9.5V20a1 1 0 0 0 1 1h4v-5.5a1 1 0 0 1 1-1h1a1 1 0 0 1 1 1V21h4a1 1 0 0 0 1-1V9.5"></path>' +
        '</svg>';
      homeBtn.addEventListener('click', function(ev) {{
        ev.stopPropagation();
        closeAll();
        if (isHomePage()) return;
        invokeMenuAction('nav_home');
      }});
      bar.appendChild(homeBtn);

      document.body.appendChild(bar);

      document.addEventListener('pointerdown', function(ev) {{
        if (!bar.contains(ev.target)) closeAll();
      }});
      document.addEventListener('keydown', function(ev) {{
        if (ev.key === 'Escape') closeAll();
      }});
      window.addEventListener('blur', closeAll);
    }}

    if (!applyRootStyle()) {{
      document.addEventListener('DOMContentLoaded', applyRootStyle, {{ once: true }});
    }}
    if (document.readyState === 'loading') {{
      document.addEventListener('DOMContentLoaded', mountMenubar, {{ once: true }});
    }} else {{
      mountMenubar();
    }}
  }}
}})();"##
    )
}

fn is_internal_url(url: &tauri::Url) -> bool {
    let scheme = url.scheme();
    if scheme == "tauri" || scheme == "about" || scheme == "data" || scheme == "blob" {
        return true;
    }
    if let Some(host) = url.host_str() {
        if host == "tauri.localhost" || host == "localhost" || host == "127.0.0.1" {
            return true;
        }
    }
    false
}

fn is_gantt_page(window: &WebviewWindow) -> bool {
    window
        .url()
        .map(|u| {
            let p = u.path().to_ascii_lowercase();
            p.ends_with("/gantt.html") || p == "gantt.html"
        })
        .unwrap_or(false)
}

fn execute_view_action(window: &WebviewWindow, state: &Arc<AppState>, action: &str) -> bool {
    match action {
        "view_reload" => {
            let _ = window.eval("window.location.reload();");
            true
        }
        "view_devtools" => {
            if window.is_devtools_open() {
                window.close_devtools();
            } else {
                window.open_devtools();
            }
            true
        }
        "view_zoom_reset" => {
            if is_gantt_page(window) {
                let _ = window.set_zoom(state.set_zoom(1.0));
                let _ = window.eval(
                    "if (typeof window.__PMBOK_CHART_ZOOM__ === 'function') window.__PMBOK_CHART_ZOOM__('reset');",
                );
            } else {
                let _ = window.set_zoom(state.set_zoom(1.0));
            }
            true
        }
        "view_zoom_in" => {
            if is_gantt_page(window) {
                let _ = window.set_zoom(state.set_zoom(1.0));
                let _ = window.eval(
                    "if (typeof window.__PMBOK_CHART_ZOOM__ === 'function') window.__PMBOK_CHART_ZOOM__('in');",
                );
            } else {
                let _ = window.set_zoom(state.adjust_zoom(0.1));
            }
            true
        }
        "view_zoom_out" => {
            if is_gantt_page(window) {
                let _ = window.set_zoom(state.set_zoom(1.0));
                let _ = window.eval(
                    "if (typeof window.__PMBOK_CHART_ZOOM__ === 'function') window.__PMBOK_CHART_ZOOM__('out');",
                );
            } else {
                let _ = window.set_zoom(state.adjust_zoom(-0.1));
            }
            true
        }
        "view_fullscreen" => {
            let is_fs = window.is_fullscreen().unwrap_or(false);
            let _ = window.set_fullscreen(!is_fs);
            true
        }
        "view_export_telemetry" => {
            let data_dir = state.get_data_dir();
            let caches = state.cache_metrics();
            match state.telemetry.write_rotating_snapshot(&data_dir, caches) {
                Ok(path) => {
                    println!("[YPmbok Telemetry] Exported snapshot -> {}", path.display());
                    let _ = reveal_file_in_explorer(&path);
                }
                Err(err) => {
                    eprintln!("[YPmbok Telemetry] Export failed: {err}");
                }
            }
            true
        }
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// Unified window builders (Option B: main + singleton ypmind window)
// ---------------------------------------------------------------------------

fn attach_common_window_hooks<'a>(
    mut builder: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
    app: &AppHandle,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let app_handle_nav = app.clone();
    builder = builder
        .disable_drag_drop_handler()
        .on_download(|_webview, event| {
            if let DownloadEvent::Requested { destination, .. } = event {
                if let Some(file_name) = destination.file_name().map(|n| n.to_owned()) {
                    #[cfg(target_os = "windows")]
                    {
                        if let Ok(profile) = std::env::var("USERPROFILE") {
                            let downloads = PathBuf::from(profile).join("Downloads");
                            if downloads.is_dir() {
                                *destination = downloads.join(file_name);
                            }
                        }
                    }
                }
            }
            true
        })
        .on_navigation(move |url| {
            if is_internal_url(url) {
                true
            } else {
                let s = url.as_str();
                if s.starts_with("https://") || s.starts_with("http://") {
                    use tauri_plugin_opener::OpenerExt;
                    let _ = app_handle_nav.opener().open_url(s, None::<&str>);
                }
                false
            }
        });

    #[cfg(target_os = "windows")]
    {
        if let Some(profile_dir) = resolve_webview_data_dir() {
            builder = builder.data_directory(profile_dir);
        }
        builder = builder.additional_browser_args(
            "--disable-background-networking --disable-component-update --disable-domain-reliability --disable-breakpad --no-pings --disable-gpu-shader-disk-cache --disk-cache-size=1",
        );
    }

    builder
}

fn create_main_window(app: &AppHandle, state: &AppState) -> tauri::Result<WebviewWindow> {
    let api_base = state.get_api_base_url();
    let builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("YPmbok — Home")
        .inner_size(1200.0, 800.0)
        .min_inner_size(900.0, 600.0)
        .visible(true)
        .initialization_script(&build_init_script(&api_base, true));
    let win = attach_common_window_hooks(builder, app).build()?;
    state
        .telemetry
        .active_windows
        .fetch_add(1, Ordering::Relaxed);
    state
        .telemetry
        .record_event("window_open", "main".to_string(), None);
    Ok(win)
}

fn open_new_ypmind_window(app: &AppHandle, state: &Arc<AppState>) -> tauri::Result<String> {
    let idx = YPMIND_WINDOW_COUNTER.fetch_add(1, Ordering::SeqCst);
    // Determine if ANY YPmind window is currently active (not closing).
    let is_first = {
        let set = active_ypmind_labels().lock().unwrap();
        set.is_empty()
    };
    let label = if app.get_webview_window("ypmind").is_none() {
        "ypmind".to_string()
    } else {
        format!("ypmind-{idx}")
    };
    let title = if is_first {
        "YPmind - SW".to_string()
    } else {
        format!("YPmind - SW ({idx})")
    };
    let url_path = if is_first {
        "ypmind.html"
    } else {
        "ypmind.html?fresh=1"
    };

    if is_first {
        // Hydrate synchronously so the very first /api/last-mindmap?lite=1 always sees disk data.
        state.hydrate_mindmap_from_disk_once();
    }

    let api_base = state.get_api_base_url();
    let fresh_flag_js = if is_first {
        "window.__YPMBOK_YPMIND_FRESH__ = false;"
    } else {
        "window.__YPMBOK_YPMIND_FRESH__ = true;"
    };
    let init_js = format!("{fresh_flag_js}\n{}", build_init_script(&api_base, false));

    let builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::App(url_path.into()))
        .title(&title)
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 640.0)
        .decorations(false)
        .maximized(true)
        .visible(true)
        .background_color(tauri::window::Color(241, 245, 249, 255))
        .initialization_script(&init_js);

    let _win = attach_common_window_hooks(builder, app).build()?;
    if let Ok(mut set) = active_ypmind_labels().lock() {
        set.insert(label.clone());
    }
    state
        .telemetry
        .active_windows
        .fetch_add(1, Ordering::Relaxed);
    state
        .telemetry
        .record_event("window_open", format!("{label} fresh={}", !is_first), None);
    Ok(label)
}

// ---------------------------------------------------------------------------
// Unified Tauri IPC commands
// ---------------------------------------------------------------------------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct DesktopInfo {
    version: String,
    env_path: String,
    has_api_key: bool,
    api_base_url: String,
}

#[tauri::command]
async fn open_ypmind_window(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    state.telemetry.record_ipc_call("open_ypmind_window");
    let state_arc = Arc::clone(&state);
    match open_new_ypmind_window(&app, &state_arc) {
        Ok(label) => Ok(json!({ "ok": true, "created": true, "label": label })),
        Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })),
    }
}

#[tauri::command]
async fn open_ypmd_window(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    state.telemetry.record_ipc_call("open_ypmd_window");
    match ypmd::open_ypmd_window(&app) {
        Ok(label) => Ok(json!({ "ok": true, "label": label })),
        Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })),
    }
}

#[tauri::command]
fn desktop_get_info(state: State<'_, Arc<AppState>>) -> DesktopInfo {
    let key = state.get_api_key();
    DesktopInfo {
        version: APP_VERSION.to_string(),
        env_path: state.env_path().to_string_lossy().into_owned(),
        has_api_key: !key.is_empty(),
        api_base_url: state.get_api_base_url(),
    }
}

#[tauri::command]
async fn desktop_new_window(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
) -> Result<serde_json::Value, String> {
    state.telemetry.record_ipc_call("desktop_new_window");
    let state_arc = Arc::clone(&state);
    match open_new_ypmind_window(&app, &state_arc) {
        Ok(label) => Ok(json!({ "ok": true, "created": true, "label": label })),
        Err(e) => Ok(json!({ "ok": false, "error": e.to_string() })),
    }
}

#[tauri::command]
fn desktop_print(window: WebviewWindow) -> serde_json::Value {
    match window.print() {
        Ok(_) => json!({ "ok": true }),
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

#[tauri::command]
fn desktop_set_zoom(window: WebviewWindow, factor: f64) -> serde_json::Value {
    let clamped = factor.clamp(0.5, 2.5);
    match window.set_zoom(clamped) {
        Ok(_) => json!({ "ok": true, "zoom": clamped }),
        Err(e) => json!({ "ok": false, "error": e.to_string() }),
    }
}

#[tauri::command]
fn view_action(window: WebviewWindow, state: State<'_, Arc<AppState>>, action: String) {
    let state_arc: Arc<AppState> = Arc::clone(&state);
    execute_view_action(&window, &state_arc, &action);
}

#[tauri::command]
async fn menu_action(app: AppHandle, action: String) {
    handle_menu_event(&app, &action);
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveFileFilterInput {
    name: String,
    extensions: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SaveFileRequest {
    default_filename: String,
    #[serde(default)]
    title: Option<String>,
    #[serde(default)]
    text_content: Option<String>,
    #[serde(default)]
    data_base64: Option<String>,
    #[serde(default)]
    data_url: Option<String>,
    #[serde(default)]
    filters: Vec<SaveFileFilterInput>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveFileResult {
    ok: bool,
    canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    file_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

fn decode_save_payload_bytes(req: &SaveFileRequest) -> Result<Vec<u8>, String> {
    if let Some(ref b64) = req.data_base64 {
        return BASE64
            .decode(b64.trim())
            .map_err(|e| format!("바이너리 데이터 디코딩 실패: {e}"));
    }
    if let Some(ref url) = req.data_url {
        if let Some((_, payload)) = url.trim().split_once(";base64,") {
            return BASE64
                .decode(payload.trim())
                .map_err(|e| format!("이미지/데이터 URL 디코딩 실패: {e}"));
        }
        return Err("지원되지 않는 데이터 URL 형식입니다.".to_string());
    }
    if let Some(ref text) = req.text_content {
        return Ok(text.as_bytes().to_vec());
    }
    Err("저장할 파일 데이터가 비어 있습니다.".to_string())
}

#[tauri::command]
async fn desktop_save_file(
    window: WebviewWindow,
    state: State<'_, Arc<AppState>>,
    request: SaveFileRequest,
) -> Result<SaveFileResult, String> {
    let bytes = match decode_save_payload_bytes(&request) {
        Ok(b) => b,
        Err(err) => {
            return Ok(SaveFileResult {
                ok: false,
                canceled: false,
                saved_path: None,
                file_name: None,
                error: Some(err),
            });
        }
    };

    #[cfg(target_os = "windows")]
    let owner_hwnd: isize = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    #[cfg(not(target_os = "windows"))]
    let owner_hwnd: isize = {
        let _ = &window;
        0
    };

    let dialog_title = request
        .title
        .clone()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| "파일 저장".to_string());
    let default_filename = request.default_filename.clone();
    let initial_dir = state.get_last_save_dir();
    let filters: Vec<FileFilter> = request
        .filters
        .into_iter()
        .map(|f| FileFilter {
            name: f.name,
            extensions: f.extensions,
        })
        .collect();

    let picked = tokio::task::spawn_blocking(move || {
        show_save_file_dialog(
            owner_hwnd,
            &dialog_title,
            &default_filename,
            initial_dir.as_ref(),
            &filters,
        )
    })
    .await
    .map_err(|e| format!("저장 대화상자 실행 오류: {e}"))?;

    let target_path = match picked {
        Ok(Some(path)) => path,
        Ok(None) => {
            return Ok(SaveFileResult {
                ok: false,
                canceled: true,
                saved_path: None,
                file_name: None,
                error: None,
            });
        }
        Err(err) => {
            return Ok(SaveFileResult {
                ok: false,
                canceled: false,
                saved_path: None,
                file_name: None,
                error: Some(err),
            });
        }
    };

    if let Some(parent) = target_path.parent() {
        if !parent.as_os_str().is_empty() {
            if let Err(e) = tokio::fs::create_dir_all(parent).await {
                return Ok(SaveFileResult {
                    ok: false,
                    canceled: false,
                    saved_path: None,
                    file_name: None,
                    error: Some(format!("저장 폴더를 생성할 수 없습니다: {e}")),
                });
            }
            state.set_last_save_dir(parent.to_path_buf());
        }
    }

    if let Err(e) = tokio::fs::write(&target_path, &bytes).await {
        return Ok(SaveFileResult {
            ok: false,
            canceled: false,
            saved_path: None,
            file_name: None,
            error: Some(format!("파일 저장에 실패했습니다: {e}")),
        });
    }

    let file_name = target_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned());
    Ok(SaveFileResult {
        ok: true,
        canceled: false,
        saved_path: Some(target_path.to_string_lossy().into_owned()),
        file_name,
        error: None,
    })
}

#[tauri::command]
fn desktop_reveal_file(path: String) -> serde_json::Value {
    let target = PathBuf::from(&path);
    if !target.exists() {
        return json!({ "ok": false, "error": "파일을 찾을 수 없습니다." });
    }
    match reveal_file_in_explorer(&target) {
        Ok(_) => json!({ "ok": true }),
        Err(e) => json!({ "ok": false, "error": e }),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PickFolderResult {
    canceled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[tauri::command]
async fn desktop_pick_folder(
    window: WebviewWindow,
    state: State<'_, Arc<AppState>>,
) -> Result<PickFolderResult, String> {
    #[cfg(target_os = "windows")]
    let owner_hwnd: isize = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    #[cfg(not(target_os = "windows"))]
    let owner_hwnd: isize = {
        let _ = &window;
        0
    };

    let picked = tokio::task::spawn_blocking(move || {
        crate::folder_browser::show_pick_folder_dialog(owner_hwnd, "마인드맵 파일 폴더 선택")
    })
    .await
    .map_err(|e| format!("폴더 선택 대화상자 실행 오류: {e}"))?;

    match picked {
        Ok(Some(path)) => {
            state.register_allowed_folder(&path);
            let display = crate::folder_browser::strip_windows_verbatim_prefix(&path);
            Ok(PickFolderResult {
                canceled: false,
                path: Some(display),
                error: None,
            })
        }
        Ok(None) => Ok(PickFolderResult {
            canceled: true,
            path: None,
            error: None,
        }),
        Err(err) => Ok(PickFolderResult {
            canceled: false,
            path: None,
            error: Some(err),
        }),
    }
}

#[tauri::command]
async fn desktop_scan_folder(
    state: State<'_, Arc<AppState>>,
    path: String,
) -> Result<crate::folder_browser::FolderScanResult, String> {
    let target = PathBuf::from(path.trim());
    state.register_allowed_folder(&target);
    let scan = tokio::task::spawn_blocking(move || {
        crate::folder_browser::scan_supported_folder(
            &target,
            crate::folder_browser::MAX_SCAN_DEPTH,
            crate::folder_browser::MAX_SCAN_ENTRIES,
        )
    })
    .await
    .map_err(|e| format!("폴더 스캔 오류: {e}"))??;
    Ok(scan)
}

#[tauri::command]
fn desktop_remove_folder(state: State<'_, Arc<AppState>>, path: String) -> serde_json::Value {
    state.remove_allowed_folder(&PathBuf::from(path.trim()));
    json!({ "ok": true })
}

#[tauri::command]
fn desktop_register_folders(
    state: State<'_, Arc<AppState>>,
    paths: Vec<String>,
) -> serde_json::Value {
    for p in paths {
        state.register_allowed_folder(&PathBuf::from(p.trim()));
    }
    json!({ "ok": true })
}

#[tauri::command]
fn desktop_flush_mindmap(state: State<'_, Arc<AppState>>) -> serde_json::Value {
    state.flush_mindmap_sync();
    json!({ "ok": true })
}

#[tauri::command]
fn open_external_url(app: AppHandle, url: String) -> serde_json::Value {
    if url.starts_with("https://") || url.starts_with("http://") {
        use tauri_plugin_opener::OpenerExt;
        match app.opener().open_url(&url, None::<&str>) {
            Ok(_) => json!({ "ok": true }),
            Err(e) => json!({ "ok": false, "error": e.to_string() }),
        }
    } else {
        json!({ "ok": false, "error": "Only http/https URLs are allowed" })
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ChangeApiKeyResult {
    changed: bool,
    has_api_key: bool,
}

#[tauri::command]
async fn open_api_key_dialog(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    mode: Option<String>,
) -> Result<ChangeApiKeyResult, String> {
    if let Some(existing) = app.get_webview_window("key-dialog") {
        let _ = existing.set_focus();
        return Ok(ChangeApiKeyResult {
            changed: false,
            has_api_key: !state.get_api_key().is_empty(),
        });
    }

    let dialog_mode = match mode.as_deref() {
        Some("pdf") => "pdf",
        Some("startup") => "startup",
        _ => "change",
    };
    let current_has_key = if !state.get_api_key().is_empty() {
        "1"
    } else {
        "0"
    };
    let env_path_str = state.env_path().to_string_lossy().into_owned();
    let encoded_env: String =
        percent_encoding::utf8_percent_encode(&env_path_str, percent_encoding::NON_ALPHANUMERIC)
            .to_string();

    let url_path = format!(
        "key-dialog.html?mode={dialog_mode}&envPath={encoded_env}&hasKey={current_has_key}"
    );

    let (tx, rx) = oneshot::channel::<Option<String>>();
    {
        let mut guard = state.key_dialog_waiter.lock().unwrap();
        if let Some(old_tx) = guard.take() {
            let _ = old_tx.send(None);
        }
        *guard = Some(tx);
    }

    let api_base = state.get_api_base_url();
    let builder =
        WebviewWindowBuilder::new(&app, "key-dialog", WebviewUrl::App(url_path.into()))
            .title("YPmind - API Key 설정")
            .inner_size(500.0, 560.0)
            .resizable(false)
            .maximizable(false)
            .minimizable(dialog_mode == "startup")
            .decorations(false)
            .center()
            .always_on_top(true)
            .visible(true)
            .background_color(tauri::window::Color(11, 17, 32, 255))
            .initialization_script(&build_init_script(&api_base, false));

    let _win = match attach_common_window_hooks(builder, &app).build() {
        Ok(w) => w,
        Err(e) => {
            let mut guard = state.key_dialog_waiter.lock().unwrap();
            guard.take();
            return Err(e.to_string());
        }
    };

    let result_key = rx.await.ok().flatten();
    Ok(ChangeApiKeyResult {
        changed: result_key.is_some(),
        has_api_key: !state.get_api_key().is_empty(),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct SubmitKeyResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    saved_to: Option<String>,
}

#[tauri::command]
async fn key_dialog_submit(
    app: AppHandle,
    state: State<'_, Arc<AppState>>,
    key: String,
) -> Result<SubmitKeyResult, String> {
    let trimmed = key.trim().trim_matches(|c| c == '"' || c == '\'').to_string();
    if trimmed.is_empty() {
        return Ok(SubmitKeyResult {
            ok: false,
            error: Some("API Key를 입력해주세요.".to_string()),
            saved_to: None,
        });
    }

    if let Some(err) = gemini::validate_api_key(&state.http_client, &trimmed).await {
        return Ok(SubmitKeyResult {
            ok: false,
            error: Some(err),
            saved_to: None,
        });
    }

    let saved_path = match state.set_api_key(&trimmed) {
        Ok(p) => p.to_string_lossy().into_owned(),
        Err(_) => state.env_path().to_string_lossy().into_owned(),
    };

    let state_clone = Arc::clone(&state);
    let app_clone = app.clone();
    let key_clone = trimmed.clone();
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        if let Ok(mut guard) = state_clone.key_dialog_waiter.lock() {
            if let Some(tx) = guard.take() {
                let _ = tx.send(Some(key_clone));
            }
        }
        if let Some(win) = app_clone.get_webview_window("key-dialog") {
            let _ = win.close();
        }
    });

    Ok(SubmitKeyResult {
        ok: true,
        error: None,
        saved_to: Some(saved_path),
    })
}

#[tauri::command]
fn key_dialog_cancel(app: AppHandle, state: State<'_, Arc<AppState>>) {
    if let Ok(mut guard) = state.key_dialog_waiter.lock() {
        if let Some(tx) = guard.take() {
            let _ = tx.send(None);
        }
    }
    if let Some(win) = app.get_webview_window("key-dialog") {
        let _ = win.close();
    }
}

fn handle_menu_event(app: &AppHandle, menu_id: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let state = app.state::<Arc<AppState>>();
    let state_arc: Arc<AppState> = Arc::clone(&state);

    if let Some((_, _, page)) = NAV_ITEMS.iter().find(|(id, _, _)| *id == menu_id) {
        if *page == "ypmind" {
            let app_clone = app.clone();
            let state_spawn = Arc::clone(&state_arc);
            tauri::async_runtime::spawn(async move {
                if let Err(err) = open_new_ypmind_window(&app_clone, &state_spawn) {
                    eprintln!("[YPmbok] Failed to open YPmind window: {err}");
                }
            });
            return;
        }
        if *page == "ypmd" {
            let app_clone = app.clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = ypmd::open_ypmd_window(&app_clone) {
                    eprintln!("[YPmbok] Failed to open YPmd window: {err}");
                }
            });
            return;
        }
        if *page == "gantt.html" {
            let _ = window.set_zoom(state.set_zoom(1.0));
        }
        let encoded = serde_json::to_string(page).unwrap_or_else(|_| "\"index.html\"".to_string());
        let _ = window.eval(format!("window.location.href = {encoded};"));
        return;
    }

    if execute_view_action(&window, &state_arc, menu_id) {
        return;
    }

    match menu_id {
        "data_open" => {
            let dir = state.get_data_dir();
            if let Err(err) = open_folder_in_explorer(&dir) {
                eprintln!("[YPmbok] {err}");
            }
        }
        "data_change" => {
            // L8 fix: prevent concurrent overlapping OS folder picker dialogs.
            if state
                .folder_dialog_open
                .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                .is_err()
            {
                return;
            }
            #[cfg(target_os = "windows")]
            let owner_hwnd: isize = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            #[cfg(not(target_os = "windows"))]
            let owner_hwnd: isize = 0;

            let state_clone = Arc::clone(&state);
            let win_clone = window.clone();
            let app_clone = app.clone();
            std::thread::spawn(move || {
                let picked = pick_folder_dialog(owner_hwnd, "Select YPmbok Data Folder");
                state_clone
                    .folder_dialog_open
                    .store(false, Ordering::SeqCst);
                if let Some(selected) = picked {
                    println!("[YPmbok] Selected data folder: {}", selected.display());
                    state_clone.set_data_dir(selected);
                    let _ = win_clone.eval("if (window.__YPMBOK_CLEAR_SESSION_CACHE__) window.__YPMBOK_CLEAR_SESSION_CACHE__(); window.location.reload();");
                    reload_all_ypmind_windows(&app_clone);
                }
            });
        }
        "data_reset" => {
            let def = state.reset_data_dir();
            println!("[YPmbok] Reset data folder to default: {}", def.display());
            let _ = window.eval("if (window.__YPMBOK_CLEAR_SESSION_CACHE__) window.__YPMBOK_CLEAR_SESSION_CACHE__(); window.location.reload();");
            reload_all_ypmind_windows(app);
        }
        _ => {}
    }
}

pub fn run() {
    let default_data_dir = resolve_default_data_dir();
    let app_state = AppState::new(default_data_dir.clone(), 30_000);

    let std_listener = std::net::TcpListener::bind("127.0.0.1:0")
        .expect("failed to bind local YPmbok API server port");
    std_listener
        .set_nonblocking(true)
        .expect("failed to set nonblocking listener");
    let local_addr = std_listener
        .local_addr()
        .expect("failed to get local API server address");
    let api_base = format!("http://127.0.0.1:{}", local_addr.port());
    app_state.set_api_base_url(api_base.clone());

    println!();
    println!("  YPmbok Server (Rust/Axum) running at {api_base}");
    println!("  DATA_DIR: {}", default_data_dir.display());
    println!();

    let router = api::build_router(Arc::clone(&app_state));
    let state_for_setup = Arc::clone(&app_state);
    let state_for_exit = Arc::clone(&app_state);
    let ypmd_state = ypmd::YpmdState::new();
    let ypmd_for_proto = Arc::clone(&ypmd_state);
    let ypmd_for_exit = Arc::clone(&ypmd_state);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .manage(app_state)
        .manage(ypmd_state)
        .register_uri_scheme_protocol("ypmd-asset", move |_ctx, req| {
            ypmd::ypmd_asset_response(&ypmd_for_proto, req.uri().path())
        })
        .invoke_handler(tauri::generate_handler![
            open_ypmind_window,
            open_ypmd_window,
            desktop_get_info,
            desktop_new_window,
            desktop_print,
            desktop_set_zoom,
            desktop_save_file,
            desktop_reveal_file,
            desktop_pick_folder,
            desktop_scan_folder,
            desktop_remove_folder,
            desktop_register_folders,
            desktop_flush_mindmap,
            open_external_url,
            open_api_key_dialog,
            key_dialog_submit,
            key_dialog_cancel,
            view_action,
            menu_action,
            // YPmd integrated commands (41)
            ypmd::get_config,
            ypmd::save_config,
            ypmd::choose_folder,
            ypmd::open_folder,
            ypmd::close_folder,
            ypmd::get_folders,
            ypmd::open_dropped_path,
            ypmd::get_tree,
            ypmd::open_data_folder,
            ypmd::open_doc,
            ypmd::close_doc,
            ypmd::new_doc,
            ypmd::new_folder,
            ypmd::save_doc_at,
            ypmd::check_doc_change,
            ypmd::plan_rename,
            ypmd::execute_rename,
            ypmd::plan_move,
            ypmd::execute_move,
            ypmd::trash_info,
            ypmd::move_to_trash,
            ypmd::duplicate_doc,
            ypmd::transfer_node,
            ypmd::get_backlinks,
            ypmd::get_link_items,
            ypmd::get_doc_link,
            ypmd::search_notes,
            ypmd::search_doc_lines,
            ypmd::get_tags,
            ypmd::paste_image,
            ypmd::insert_image_file,
            ypmd::render_full,
            ypmd::render_delta,
            ypmd::table_at,
            ypmd::table_insert,
            ypmd::table_apply,
            ypmd::open_external,
            ypmd::export_html,
            ypmd::export_pdf,
            ypmd::reveal_file,
            ypmd::open_file,
        ])
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { .. } => {
                let state = window.state::<Arc<AppState>>();
                let label = window.label();
                if label == "key-dialog" {
                    if let Ok(mut guard) = state.key_dialog_waiter.lock() {
                        if let Some(tx) = guard.take() {
                            let _ = tx.send(None);
                        }
                    }
                } else if is_ypmind_label(label) {
                    state.flush_mindmap_sync();
                    let remaining = if let Ok(mut set) = active_ypmind_labels().lock() {
                        set.remove(label);
                        set.len()
                    } else {
                        0
                    };
                    if remaining == 0 {
                        state.clear_ypimg_cache();
                    }
                } else if label == "main" {
                    state.flush_mindmap_sync();
                    state.clear_ypimg_cache();
                }
            }
            WindowEvent::Destroyed => {
                let state = window.state::<Arc<AppState>>();
                let label = window.label();
                if label == "key-dialog" {
                    if let Ok(mut guard) = state.key_dialog_waiter.lock() {
                        if let Some(tx) = guard.take() {
                            let _ = tx.send(None);
                        }
                    }
                } else if is_ypmind_label(label) {
                    let remaining = if let Ok(mut set) = active_ypmind_labels().lock() {
                        set.remove(label);
                        set.len()
                    } else {
                        0
                    };
                    if remaining == 0 {
                        state.clear_ypimg_cache();
                    }
                    let prev = state.telemetry.active_windows.load(Ordering::Relaxed);
                    if prev > 0 {
                        state
                            .telemetry
                            .active_windows
                            .fetch_sub(1, Ordering::Relaxed);
                    }
                    state
                        .telemetry
                        .record_event("window_destroyed", label.to_string(), None);
                } else if label == "main" {
                    let prev = state.telemetry.active_windows.load(Ordering::Relaxed);
                    if prev > 0 {
                        state
                            .telemetry
                            .active_windows
                            .fetch_sub(1, Ordering::Relaxed);
                    }
                }
            }
            _ => {}
        })
        .setup(move |app| {
            tauri::async_runtime::spawn(async move {
                if let Ok(listener) = tokio::net::TcpListener::from_std(std_listener) {
                    let _ = axum::serve(listener, router).await;
                }
            });

            create_main_window(app.handle(), &state_for_setup)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building YPmbok Tauri application");

    app.run(move |_app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            state_for_exit.shutdown_background_tasks();
            state_for_exit.clear_ypimg_cache();
            ypmd_for_exit.shutdown();
        }
    });
}
