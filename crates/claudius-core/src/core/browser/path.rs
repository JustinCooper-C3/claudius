//! Path normalization helpers for the browser domain.
//!
//! Canonical path form: forward-slash separated, drive letter uppercased on
//! Windows, no trailing separator (except drive roots and the POSIX root),
//! repeated separators collapsed to one (preserving UNC's leading `//`).
//!
//! All functions here are pure string manipulation — no I/O, no failures.
//! See design Section 1 of `docs/specs/20260414-project-identity-refactor/design.md`.

/// Normalize a filesystem path to its canonical stored form.
///
/// Rules (applied in order):
/// 1. Replace every `\` with `/`.
/// 2. Collapse runs of `/` to a single `/`, preserving a leading `//` (UNC).
/// 3. Strip a single trailing `/` unless the result would be empty, `/`, or
///    a drive root like `C:/`.
/// 4. If the path starts with an ASCII letter followed by `:`, uppercase the
///    drive letter.
/// 5. Case is otherwise preserved.
///
/// Idempotent: `normalize_canonical(normalize_canonical(x)) == normalize_canonical(x)`.
pub fn normalize_canonical(path: &str) -> String {
    // 1. backslash -> forward-slash
    let slashed: String = path
        .chars()
        .map(|c| if c == '\\' { '/' } else { c })
        .collect();

    // 2. Collapse runs of `/`, preserving a leading `//` (UNC).
    let is_unc = slashed.starts_with("//");
    let body_start = if is_unc { 2 } else { 0 };

    let mut collapsed = String::with_capacity(slashed.len());
    if is_unc {
        collapsed.push_str("//");
    }
    let mut prev_slash = false;
    for ch in slashed[body_start..].chars() {
        if ch == '/' {
            if !prev_slash {
                collapsed.push('/');
            }
            prev_slash = true;
        } else {
            collapsed.push(ch);
            prev_slash = false;
        }
    }

    // 4. Uppercase drive letter if present.
    let mut bytes: Vec<u8> = collapsed.into_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        bytes[0] = bytes[0].to_ascii_uppercase();
    }
    let mut out = String::from_utf8(bytes).expect("ASCII-only mutation preserves UTF-8");

    // 3. Strip trailing `/` unless drive root or POSIX root (or UNC root `//`).
    if out.len() > 1 && out.ends_with('/') {
        let is_drive_root = out.len() == 3
            && out.as_bytes()[1] == b':'
            && out.as_bytes()[0].is_ascii_alphabetic()
            && out.as_bytes()[2] == b'/';
        let is_unc_root = out == "//";
        if !is_drive_root && !is_unc_root {
            out.pop();
        }
    }

    out
}

/// Render a canonical path in native form for display.
///
/// On Windows, forward-slashes become backslashes. On other platforms the
/// canonical form is already native, so we pass through.
#[cfg(windows)]
pub fn display_path(canonical: &str) -> String {
    canonical.replace('/', "\\")
}

/// Render a canonical path in native form for display.
///
/// On non-Windows the canonical form matches the native form.
#[cfg(not(windows))]
pub fn display_path(canonical: &str) -> String {
    canonical.to_string()
}

/// Return the drive root of a canonical path, if any.
///
/// - `C:/foo/bar` -> `Some("C:/")`
/// - `C:/` -> `Some("C:/")`
/// - `/usr/local` -> `Some("/")`
/// - `/` -> `Some("/")`
/// - `relative/path`, `` -> `None`
///
/// UNC paths (`//server/share/...`) currently return `None` because the
/// "root" is server-scoped, not a drive letter or POSIX root. Callers that
/// need UNC semantics should handle that explicitly.
pub fn drive_root_of(canonical: &str) -> Option<String> {
    if canonical.is_empty() {
        return None;
    }
    let bytes = canonical.as_bytes();
    // Windows drive: letter + ':'
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = bytes[0].to_ascii_uppercase() as char;
        return Some(format!("{drive}:/"));
    }
    // UNC: no meaningful single drive root.
    if canonical.starts_with("//") {
        return None;
    }
    // POSIX absolute.
    if bytes[0] == b'/' {
        return Some("/".to_string());
    }
    None
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_backslash_to_forward_slash() {
        assert_eq!(
            normalize_canonical(r"C:\Development\claudius"),
            "C:/Development/claudius"
        );
    }

    #[test]
    fn uppercases_windows_drive_letter() {
        assert_eq!(normalize_canonical("c:/foo/bar"), "C:/foo/bar");
        assert_eq!(normalize_canonical(r"d:\work"), "D:/work");
    }

    #[test]
    fn preserves_already_uppercase_drive() {
        assert_eq!(normalize_canonical("C:/foo"), "C:/foo");
    }

    #[test]
    fn drive_root_stays_with_trailing_slash() {
        assert_eq!(normalize_canonical("C:/"), "C:/");
        assert_eq!(normalize_canonical(r"C:\"), "C:/");
        assert_eq!(normalize_canonical("c:/"), "C:/");
    }

    #[test]
    fn posix_root_stays() {
        assert_eq!(normalize_canonical("/"), "/");
    }

    #[test]
    fn strips_trailing_slash_from_non_root() {
        assert_eq!(normalize_canonical("C:/foo/"), "C:/foo");
        assert_eq!(normalize_canonical("/usr/local/"), "/usr/local");
    }

    #[test]
    fn collapses_repeated_separators() {
        assert_eq!(normalize_canonical("C://foo///bar"), "C:/foo/bar");
        assert_eq!(normalize_canonical("/usr//local///bin"), "/usr/local/bin");
        assert_eq!(normalize_canonical(r"C:\\foo\\\bar"), "C:/foo/bar");
    }

    #[test]
    fn unc_preserves_leading_double_slash() {
        assert_eq!(
            normalize_canonical(r"\\server\share\path"),
            "//server/share/path"
        );
        assert_eq!(
            normalize_canonical("//server//share//path/"),
            "//server/share/path"
        );
    }

    #[test]
    fn posix_passthrough() {
        assert_eq!(normalize_canonical("/usr/local/bin"), "/usr/local/bin");
        assert_eq!(normalize_canonical("/home/user"), "/home/user");
    }

    #[test]
    fn empty_passthrough() {
        assert_eq!(normalize_canonical(""), "");
    }

    #[test]
    fn idempotent_roundtrip() {
        let inputs = [
            r"C:\Development\claudius",
            "c:/foo//bar/",
            "/usr/local/",
            r"\\server\share\path\",
            "C:/",
            "/",
            "",
            "relative/path",
            r"D:\Work\\Nested\\\Dir",
        ];
        for input in inputs {
            let once = normalize_canonical(input);
            let twice = normalize_canonical(&once);
            assert_eq!(
                once, twice,
                "normalize_canonical not idempotent for input: {input:?}"
            );
        }
    }

    #[test]
    fn drive_root_of_windows() {
        assert_eq!(drive_root_of("C:/foo/bar"), Some("C:/".to_string()));
        assert_eq!(drive_root_of("C:/"), Some("C:/".to_string()));
        assert_eq!(drive_root_of("d:/foo"), Some("D:/".to_string()));
    }

    #[test]
    fn drive_root_of_posix() {
        assert_eq!(drive_root_of("/usr/local"), Some("/".to_string()));
        assert_eq!(drive_root_of("/"), Some("/".to_string()));
    }

    #[test]
    fn drive_root_of_relative_or_empty() {
        assert_eq!(drive_root_of(""), None);
        assert_eq!(drive_root_of("relative/path"), None);
        assert_eq!(drive_root_of("foo"), None);
    }

    #[test]
    fn drive_root_of_unc_returns_none() {
        // UNC paths don't have a drive-letter or POSIX root; caller handles.
        assert_eq!(drive_root_of("//server/share/path"), None);
    }

    #[cfg(windows)]
    #[test]
    fn display_path_windows_uses_backslash() {
        assert_eq!(
            display_path("C:/Development/claudius"),
            r"C:\Development\claudius"
        );
        assert_eq!(display_path("C:/"), r"C:\");
    }

    #[cfg(not(windows))]
    #[test]
    fn display_path_unix_passthrough() {
        assert_eq!(display_path("/usr/local/bin"), "/usr/local/bin");
    }
}
