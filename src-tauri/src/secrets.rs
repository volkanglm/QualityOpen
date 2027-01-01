//! API keys and sign-in tokens in the OS credential store
//! (macOS Keychain / Windows Credential Manager).
//!
//! The commands run off the main thread (`async`) because the OS may show a
//! permission prompt and block until the user answers.

/// Only the app's own entries are reachable from the web context.
const SERVICE: &str = "qualityopen";
const ALLOWED_KEYS: &[&str] = &[
    "openai",
    "anthropic",
    "gemini",
    "google_refresh_token",
    "firebase_refresh_token",
];

fn check_entry(service: &str, key: &str) -> Result<(), String> {
    if service == SERVICE && ALLOWED_KEYS.contains(&key) {
        Ok(())
    } else {
        Err(format!("Keychain entry not allowed: {service}/{key}"))
    }
}

/// Save a secret, replacing any existing value.
#[tauri::command(async)]
pub fn keyring_set(service: String, key: String, value: String) -> Result<(), String> {
    check_entry(&service, &key)?;
    store::set(&service, &key, &value)
}

/// Read a secret. Returns None if it does not exist.
#[tauri::command(async)]
pub fn keyring_get(service: String, key: String) -> Result<Option<String>, String> {
    check_entry(&service, &key)?;
    store::get(&service, &key)
}

/// Delete a secret. Does nothing if it does not exist.
#[tauri::command(async)]
pub fn keyring_delete(service: String, key: String) -> Result<(), String> {
    check_entry(&service, &key)?;
    store::delete(&service, &key)
}

#[cfg(any(target_os = "macos", target_os = "windows"))]
mod store {
    use keyring::{Entry, Error};

    fn entry(service: &str, key: &str) -> Result<Entry, String> {
        Entry::new(service, key).map_err(|e| format!("Keychain error: {e}"))
    }

    pub fn set(service: &str, key: &str, value: &str) -> Result<(), String> {
        entry(service, key)?
            .set_password(value)
            .map_err(|e| format!("Keychain write failed: {e}"))
    }

    pub fn get(service: &str, key: &str) -> Result<Option<String>, String> {
        match entry(service, key)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(Error::NoEntry) => Ok(None),
            Err(e) => Err(format!("Keychain read failed: {e}")),
        }
    }

    pub fn delete(service: &str, key: &str) -> Result<(), String> {
        match entry(service, key)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(e) => Err(format!("Keychain delete failed: {e}")),
        }
    }
}

/// QualityOpen ships for macOS and Windows only; other targets just compile.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
mod store {
    const UNSUPPORTED: &str = "Secure storage is not available on this platform";

    pub fn set(_: &str, _: &str, _: &str) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
    pub fn get(_: &str, _: &str) -> Result<Option<String>, String> {
        Err(UNSUPPORTED.into())
    }
    pub fn delete(_: &str, _: &str) -> Result<(), String> {
        Err(UNSUPPORTED.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_entries_are_allowed() {
        assert!(check_entry("qualityopen", "openai").is_ok());
        assert!(check_entry("qualityopen", "google_refresh_token").is_ok());
        assert!(check_entry("qualityopen", "something_else").is_err());
        assert!(check_entry("other-app", "openai").is_err());
    }

    /// Writes to the real credential store under a throwaway name, so it is
    /// opt-in: `cargo test --lib -- --ignored`.
    #[test]
    #[ignore]
    #[cfg(any(target_os = "macos", target_os = "windows"))]
    fn round_trip_in_os_store() {
        let (service, key) = ("qualityopen-selftest", "round-trip");
        store::set(service, key, "değer-1").unwrap();
        store::set(service, key, "değer-2").unwrap();
        let read = store::get(service, key);
        store::delete(service, key).unwrap();
        assert_eq!(read.unwrap().as_deref(), Some("değer-2"));
        assert_eq!(store::get(service, key).unwrap(), None);
        store::delete(service, key).unwrap();
    }
}
