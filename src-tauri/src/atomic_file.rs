use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::thread;
use std::time::Duration;
use uuid::Uuid;

pub fn write_replace(path: &Path, contents: &[u8]) -> io::Result<()> {
    write_replace_checked(path, contents, || Ok(()))
}

pub fn write_replace_checked(
    path: &Path,
    contents: &[u8],
    mut before_replace: impl FnMut() -> io::Result<()>,
) -> io::Result<()> {
    let temp_path = path.with_file_name(format!(".prismeq-{}.tmp", Uuid::new_v4()));
    let mut temp = OpenOptions::new()
        .create_new(true)
        .write(true)
        .open(&temp_path)?;
    let written = temp.write_all(contents).and_then(|_| temp.sync_all());
    drop(temp);

    let result = written.and_then(|_| {
        let mut retries = 0;
        loop {
            before_replace()?;
            let result = replace(&temp_path, path);
            if cfg!(windows)
                && matches!(
                    result.as_ref().err().and_then(|e| e.raw_os_error()),
                    Some(32 | 33)
                )
                && retries < 5
            {
                retries += 1;
                thread::sleep(Duration::from_millis(10 * retries));
                continue;
            }
            return result;
        }
    });
    if result.is_err() {
        let _ = fs::remove_file(temp_path);
    }
    result
}

#[cfg(not(windows))]
fn replace(temp_path: &Path, path: &Path) -> io::Result<()> {
    fs::rename(temp_path, path)
}

#[cfg(windows)]
fn replace(temp_path: &Path, path: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    use std::ptr;
    use windows_sys::Win32::Storage::FileSystem::ReplaceFileW;

    let replacement: Vec<u16> = temp_path.as_os_str().encode_wide().chain([0]).collect();
    let target: Vec<u16> = path.as_os_str().encode_wide().chain([0]).collect();
    // ReplaceFileW retains the ACL and attributes of an existing destination.
    let replaced = unsafe {
        ReplaceFileW(
            target.as_ptr(),
            replacement.as_ptr(),
            ptr::null(),
            0,
            ptr::null(),
            ptr::null(),
        )
    };
    if replaced != 0 {
        return Ok(());
    }
    let error = io::Error::last_os_error();
    if error.kind() == io::ErrorKind::NotFound {
        // A newly created file has no metadata to preserve.
        fs::rename(temp_path, path)
    } else {
        Err(error)
    }
}
