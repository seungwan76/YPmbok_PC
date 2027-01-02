use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};

pub const MAX_SCAN_DEPTH: usize = 8;
pub const MAX_SCAN_ENTRIES: usize = 5_000;

const SKIP_DIRS: &[&str] = &[
    "node_modules",
    ".git",
    "target",
    "dist",
    "build",
    "__pycache__",
    ".next",
    ".cache",
];

const SUPPORTED_EXTS: &[&str] = &["md", "markdown", "json", "pdf", "xlsx"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderTreeNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ext: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub children: Vec<FolderTreeNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderScanResult {
    pub root: FolderTreeNode,
    pub file_count: usize,
    pub truncated: bool,
}

pub fn get_supported_extension(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if SUPPORTED_EXTS.contains(&ext.as_str()) {
        Some(ext)
    } else {
        None
    }
}

pub fn content_type_for_workspace_file(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("pdf") => "application/pdf",
        Some("json") => "application/json; charset=utf-8",
        Some("md") | Some("markdown") => "text/markdown; charset=utf-8",
        Some("xlsx") => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        _ => "application/octet-stream",
    }
}

fn should_skip_dir(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    SKIP_DIRS.contains(&lower.as_str())
}

fn scan_dir_recursive(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    max_entries: usize,
    seen_entries: &mut usize,
    file_count: &mut usize,
    truncated: &mut bool,
) -> Vec<FolderTreeNode> {
    if depth > max_depth || *seen_entries >= max_entries {
        if *seen_entries >= max_entries {
            *truncated = true;
        }
        return Vec::new();
    }

    let Ok(read_dir) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut dirs: Vec<(String, PathBuf)> = Vec::new();
    let mut files: Vec<(String, PathBuf, String, u64)> = Vec::new();

    for entry in read_dir.flatten() {
        if *seen_entries >= max_entries {
            *truncated = true;
            break;
        }
        let path = entry.path();
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        let name = entry.file_name().to_string_lossy().into_owned();
        if meta.is_dir() {
            if !should_skip_dir(&name) {
                dirs.push((name, path));
            }
        } else if meta.is_file() {
            if let Some(ext) = get_supported_extension(&path) {
                files.push((name, path, ext, meta.len()));
            }
        }
    }

    dirs.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));
    files.sort_by(|a, b| a.0.to_lowercase().cmp(&b.0.to_lowercase()));

    let mut children = Vec::new();

    for (name, path) in dirs {
        if *seen_entries >= max_entries {
            *truncated = true;
            break;
        }
        *seen_entries += 1;
        let sub_children = scan_dir_recursive(
            &path,
            depth + 1,
            max_depth,
            max_entries,
            seen_entries,
            file_count,
            truncated,
        );
        // Hide empty directories that contain no supported files
        if !sub_children.is_empty() {
            children.push(FolderTreeNode {
                name,
                path: path.to_string_lossy().into_owned(),
                is_dir: true,
                ext: None,
                size: None,
                children: sub_children,
            });
        }
    }

    for (name, path, ext, size) in files {
        if *seen_entries >= max_entries {
            *truncated = true;
            break;
        }
        *seen_entries += 1;
        *file_count += 1;
        children.push(FolderTreeNode {
            name,
            path: path.to_string_lossy().into_owned(),
            is_dir: false,
            ext: Some(ext),
            size: Some(size),
            children: Vec::new(),
        });
    }

    children
}

pub fn scan_supported_folder(
    root_path: &Path,
    max_depth: usize,
    max_entries: usize,
) -> Result<FolderScanResult, String> {
    if !root_path.is_dir() {
        return Err(format!(
            "폴더를 찾을 수 없습니다: {}",
            root_path.to_string_lossy()
        ));
    }

    let canonical = fs::canonicalize(root_path).unwrap_or_else(|_| root_path.to_path_buf());
    let name = canonical
        .file_name()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| canonical.to_string_lossy().into_owned());

    // Strip Windows extended-length prefix (\\?\) for clean UI display
    let display_path = strip_windows_verbatim_prefix(&canonical);

    let mut seen_entries = 0usize;
    let mut file_count = 0usize;
    let mut truncated = false;
    let children = scan_dir_recursive(
        &PathBuf::from(&display_path),
        0,
        max_depth,
        max_entries,
        &mut seen_entries,
        &mut file_count,
        &mut truncated,
    );

    Ok(FolderScanResult {
        root: FolderTreeNode {
            name,
            path: display_path,
            is_dir: true,
            ext: None,
            size: None,
            children,
        },
        file_count,
        truncated,
    })
}

pub fn strip_windows_verbatim_prefix(path: &Path) -> String {
    let raw = path.to_string_lossy().into_owned();
    if let Some(rest) = raw.strip_prefix(r"\\?\UNC\") {
        format!(r"\\{rest}")
    } else if let Some(rest) = raw.strip_prefix(r"\\?\") {
        rest.to_string()
    } else {
        raw
    }
}

/// Validates that `target` is a supported existing file residing strictly inside one of
/// the currently opened folders (prevents path traversal outside opened folders).
pub fn resolve_allowed_file(target: &Path, allowed_roots: &[PathBuf]) -> Result<PathBuf, String> {
    if !target.is_file() {
        return Err("요청한 파일을 찾을 수 없습니다.".to_string());
    }
    if get_supported_extension(target).is_none() {
        return Err("지원하지 않는 파일 형식입니다.".to_string());
    }
    let canonical_target =
        fs::canonicalize(target).map_err(|e| format!("파일 경로 확인 실패: {e}"))?;

    for root in allowed_roots {
        if let Ok(canonical_root) = fs::canonicalize(root) {
            if canonical_target.starts_with(&canonical_root) {
                return Ok(canonical_target);
            }
        }
    }

    Err("열려 있는 폴더에 포함되지 않은 파일입니다.".to_string())
}

/// Modern Windows Explorer folder picker via COM `IFileOpenDialog` (`FOS_PICKFOLDERS`).
/// Every COM interface, allocated PWSTR, and `CoInitializeEx` scope is wrapped in an RAII
/// `Drop` guard so no COM object or heap buffer can leak on success, cancel, or error.
#[cfg(target_os = "windows")]
pub fn show_pick_folder_dialog(owner_hwnd: isize, title: &str) -> Result<Option<PathBuf>, String> {
    use core::ffi::c_void;
    use std::ffi::OsString;
    use std::os::windows::ffi::OsStringExt;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Guid {
        data1: u32,
        data2: u16,
        data3: u16,
        data4: [u8; 8],
    }

    const fn guid_from_u128(v: u128) -> Guid {
        Guid {
            data1: (v >> 96) as u32,
            data2: ((v >> 80) & 0xFFFF) as u16,
            data3: ((v >> 64) & 0xFFFF) as u16,
            data4: [
                ((v >> 56) & 0xFF) as u8,
                ((v >> 48) & 0xFF) as u8,
                ((v >> 40) & 0xFF) as u8,
                ((v >> 32) & 0xFF) as u8,
                ((v >> 24) & 0xFF) as u8,
                ((v >> 16) & 0xFF) as u8,
                ((v >> 8) & 0xFF) as u8,
                (v & 0xFF) as u8,
            ],
        }
    }

    #[link(name = "ole32")]
    extern "system" {
        fn CoInitializeEx(pv_reserved: *mut c_void, dw_co_init: u32) -> i32;
        fn CoUninitialize();
        fn CoCreateInstance(
            rclsid: *const Guid,
            p_unk_outer: *mut c_void,
            dw_cls_context: u32,
            riid: *const Guid,
            ppv: *mut *mut c_void,
        ) -> i32;
        fn CoTaskMemFree(pv: *mut c_void);
    }

    struct ComInitGuard {
        should_uninit: bool,
    }
    impl Drop for ComInitGuard {
        fn drop(&mut self) {
            if self.should_uninit {
                unsafe { CoUninitialize() };
            }
        }
    }

    struct ComPtrGuard(*mut c_void);
    impl Drop for ComPtrGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe {
                    let vtbl = *(self.0 as *mut *mut usize);
                    let release: unsafe extern "system" fn(*mut c_void) -> u32 =
                        std::mem::transmute(*vtbl.add(2));
                    let _ = release(self.0);
                }
                self.0 = std::ptr::null_mut();
            }
        }
    }

    struct CoTaskMemGuard(*mut u16);
    impl Drop for CoTaskMemGuard {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { CoTaskMemFree(self.0 as *mut c_void) };
                self.0 = std::ptr::null_mut();
            }
        }
    }

    const COINIT_APARTMENTTHREADED: u32 = 0x2;
    const CLSCTX_INPROC_SERVER: u32 = 0x1;
    const RPC_E_CHANGED_MODE: i32 = 0x8001_0106_u32 as i32;
    const HRESULT_ERROR_CANCELLED: i32 = 0x8007_04C7_u32 as i32;
    const FOS_NOCHANGEDIR: u32 = 0x0000_0008;
    const FOS_PICKFOLDERS: u32 = 0x0000_0020;
    const FOS_FORCEFILESYSTEM: u32 = 0x0000_0040;
    const FOS_PATHMUSTEXIST: u32 = 0x0000_0800;
    const SIGDN_FILESYSPATH: u32 = 0x8005_8000;

    // Exact GUIDs verified against windows-0.62.2 Win32::UI::Shell
    const CLSID_FILE_OPEN_DIALOG: Guid = guid_from_u128(0xdc1c5a9c_e88a_4dde_a5a1_60f82a20aef7);
    const IID_I_FILE_OPEN_DIALOG: Guid = guid_from_u128(0xd57c7288_d4ad_4768_be02_9d969532d960);

    let init_hr = unsafe { CoInitializeEx(std::ptr::null_mut(), COINIT_APARTMENTTHREADED) };
    if init_hr < 0 && init_hr != RPC_E_CHANGED_MODE {
        return Err(format!("COM 초기화 실패 (0x{:08X})", init_hr as u32));
    }
    let _com_guard = ComInitGuard {
        should_uninit: init_hr >= 0,
    };

    let mut raw_dialog: *mut c_void = std::ptr::null_mut();
    let create_hr = unsafe {
        CoCreateInstance(
            &CLSID_FILE_OPEN_DIALOG,
            std::ptr::null_mut(),
            CLSCTX_INPROC_SERVER,
            &IID_I_FILE_OPEN_DIALOG,
            &mut raw_dialog,
        )
    };
    if create_hr < 0 || raw_dialog.is_null() {
        return Err(format!("폴더 선택 대화상자 생성 실패 (0x{:08X})", create_hr as u32));
    }
    let dialog = ComPtrGuard(raw_dialog);

    unsafe {
        let vtbl = *(dialog.0 as *mut *mut usize);

        // IFileDialog::GetOptions (slot 10)
        let get_options: unsafe extern "system" fn(*mut c_void, *mut u32) -> i32 =
            std::mem::transmute(*vtbl.add(10));
        let mut opts: u32 = 0;
        let _ = get_options(dialog.0, &mut opts);

        // IFileDialog::SetOptions (slot 9)
        let set_options: unsafe extern "system" fn(*mut c_void, u32) -> i32 =
            std::mem::transmute(*vtbl.add(9));
        let next_opts = opts | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR;
        let opt_hr = set_options(dialog.0, next_opts);
        if opt_hr < 0 {
            return Err(format!("폴더 선택 옵션 설정 실패 (0x{:08X})", opt_hr as u32));
        }

        // IFileDialog::SetTitle (slot 17)
        let title_wide: Vec<u16> = title.encode_utf16().chain(std::iter::once(0)).collect();
        let set_title: unsafe extern "system" fn(*mut c_void, *const u16) -> i32 =
            std::mem::transmute(*vtbl.add(17));
        let _ = set_title(dialog.0, title_wide.as_ptr());

        // IModalWindow::Show (slot 3)
        let show: unsafe extern "system" fn(*mut c_void, isize) -> i32 =
            std::mem::transmute(*vtbl.add(3));
        let show_hr = show(dialog.0, owner_hwnd);
        if show_hr == HRESULT_ERROR_CANCELLED {
            return Ok(None);
        }
        if show_hr < 0 {
            return Err(format!("폴더 선택 대화상자 오류 (0x{:08X})", show_hr as u32));
        }

        // IFileDialog::GetResult (slot 20)
        let get_result: unsafe extern "system" fn(*mut c_void, *mut *mut c_void) -> i32 =
            std::mem::transmute(*vtbl.add(20));
        let mut raw_item: *mut c_void = std::ptr::null_mut();
        let res_hr = get_result(dialog.0, &mut raw_item);
        if res_hr < 0 || raw_item.is_null() {
            return Ok(None);
        }
        let item = ComPtrGuard(raw_item);

        // IShellItem::GetDisplayName (slot 5)
        let item_vtbl = *(item.0 as *mut *mut usize);
        let get_display_name: unsafe extern "system" fn(*mut c_void, u32, *mut *mut u16) -> i32 =
            std::mem::transmute(*item_vtbl.add(5));
        let mut raw_name: *mut u16 = std::ptr::null_mut();
        let name_hr = get_display_name(item.0, SIGDN_FILESYSPATH, &mut raw_name);
        if name_hr < 0 || raw_name.is_null() {
            return Err(format!("선택한 폴더 경로 읽기 실패 (0x{:08X})", name_hr as u32));
        }
        let name_guard = CoTaskMemGuard(raw_name);

        let mut len = 0usize;
        while *name_guard.0.add(len) != 0 {
            len += 1;
        }
        let slice = std::slice::from_raw_parts(name_guard.0, len);
        let path = PathBuf::from(OsString::from_wide(slice));
        Ok(Some(path))
    }
}

#[cfg(not(target_os = "windows"))]
pub fn show_pick_folder_dialog(_owner_hwnd: isize, _title: &str) -> Result<Option<PathBuf>, String> {
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_tree(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "ypmind_folder_test_{tag}_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join("empty_sub")).unwrap();
        fs::create_dir_all(dir.join("node_modules/pkg")).unwrap();
        fs::write(dir.join("a.md"), "# A").unwrap();
        fs::write(dir.join("B.PDF"), b"%PDF").unwrap();
        fs::write(dir.join("ignore.exe"), b"bin").unwrap();
        fs::write(dir.join("sub/data.json"), "{}").unwrap();
        fs::write(dir.join("sub/sheet.xlsx"), b"zip").unwrap();
        fs::write(dir.join("node_modules/pkg/skip.md"), "# skip").unwrap();
        dir
    }

    #[test]
    fn scans_only_supported_extensions_and_skips_empty_and_ignored_dirs() {
        let dir = make_temp_tree("scan");
        let result = scan_supported_folder(&dir, MAX_SCAN_DEPTH, MAX_SCAN_ENTRIES).unwrap();
        assert_eq!(result.file_count, 4);
        assert!(!result.truncated);
        assert_eq!(result.root.children.len(), 3); // sub, a.md, B.PDF
        assert_eq!(result.root.children[0].name, "sub");
        assert_eq!(result.root.children[0].children.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn validates_allowed_folder_paths_and_blocks_traversal() {
        let dir = make_temp_tree("guard");
        let outside = std::env::temp_dir().join("ypmind_outside_secret.md");
        fs::write(&outside, "# secret").unwrap();

        let ok = resolve_allowed_file(&dir.join("a.md"), &[dir.clone()]);
        assert!(ok.is_ok());

        let traversal = resolve_allowed_file(&dir.join("../ypmind_outside_secret.md"), &[dir.clone()]);
        assert!(traversal.is_err());

        let unsupported = resolve_allowed_file(&dir.join("ignore.exe"), &[dir.clone()]);
        assert!(unsupported.is_err());

        let _ = fs::remove_file(&outside);
        let _ = fs::remove_dir_all(&dir);
    }
}
