//! Native page capture: save a tab's page as PDF or PNG through WebView2's
//! own capture APIs (`PrintToPdf` / `CapturePreview`), no rendering engine of
//! our own involved.

use tauri::AppHandle;

/// Save the tab's page as a PDF file at `path`.
#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn print_tab_to_pdf(app: AppHandle, tab_id: String, path: String) -> Result<(), String> {
    imp::print_to_pdf(&app, &tab_id, &path).await
}

/// Save the tab's page as a PNG screenshot at `path`.
#[cfg(target_os = "windows")]
#[tauri::command]
pub async fn capture_tab_screenshot(
    app: AppHandle,
    tab_id: String,
    path: String,
) -> Result<(), String> {
    imp::capture_screenshot(&app, &tab_id, &path).await
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn print_tab_to_pdf(_app: AppHandle, _tab_id: String, _path: String) -> Result<(), String> {
    Err("Saving pages as PDF is only supported on Windows.".to_string())
}

#[cfg(not(target_os = "windows"))]
#[tauri::command]
pub async fn capture_tab_screenshot(
    _app: AppHandle,
    _tab_id: String,
    _path: String,
) -> Result<(), String> {
    Err("Screenshots are only supported on Windows.".to_string())
}

#[cfg(target_os = "windows")]
mod imp {
    use std::path::PathBuf;
    use std::sync::mpsc;

    use tauri::{AppHandle, Manager};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2Environment6, ICoreWebView2_7, COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
    };
    use webview2_com::{CapturePreviewCompletedHandler, PrintToPdfCompletedHandler};
    use windows::core::{Interface, HSTRING};
    use windows::Win32::Foundation::HGLOBAL;
    use windows::Win32::System::Com::StructuredStorage::CreateStreamOnHGlobal;
    use windows::Win32::System::Com::{STATFLAG_NONAME, STATSTG, STREAM_SEEK_SET};

    fn webview_for_tab(app: &AppHandle, tab_id: &str) -> Result<tauri::Webview, String> {
        let label = crate::validation::webview_label_for_tab(tab_id);
        app.get_webview(&label)
            .ok_or_else(|| format!("No webview for tab {tab_id}"))
    }

    /// Run `job` on the webview's UI thread and wait for its result. The job
    /// must not block: WebView2 completion handlers are pumped on that thread.
    async fn run_on_webview<T: Send + 'static>(
        webview: tauri::Webview,
        job: impl FnOnce(tauri::webview::PlatformWebview) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let (tx, rx) = mpsc::channel::<Result<T, String>>();
        webview
            .with_webview(move |platform| {
                let _ = tx.send(job(platform));
            })
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || {
            rx.recv().map_err(|_| "Capture channel closed.".to_string())?
        })
        .await
        .map_err(|e| e.to_string())?
    }

    pub async fn print_to_pdf(app: &AppHandle, tab_id: &str, path: &str) -> Result<(), String> {
        let webview = webview_for_tab(app, tab_id)?;
        let out = PathBuf::from(path);
        run_on_webview(webview, move |platform| {
            let controller = platform.controller();
            let core = unsafe { controller.CoreWebView2() }.map_err(|e| e.to_string())?;
            let core7: ICoreWebView2_7 = core.cast().map_err(|e| e.to_string())?;
            let env6: ICoreWebView2Environment6 =
                platform.environment().cast().map_err(|e| e.to_string())?;
            let settings = unsafe { env6.CreatePrintSettings() }.map_err(|e| e.to_string())?;
            let path = HSTRING::from(out.to_string_lossy().to_string());

            let core7_for_print = core7.clone();
            let path_for_print = path.clone();
            let settings_for_print = settings.clone();
            PrintToPdfCompletedHandler::wait_for_async_operation(
                Box::new(move |handler| {
                    unsafe { core7_for_print.PrintToPdf(&path_for_print, &settings_for_print, &handler) }
                        .map_err(Into::into)
                }),
                Box::new(|hr, success| {
                    hr?;
                    if success {
                        Ok(())
                    } else {
                        Err(windows::Win32::Foundation::E_FAIL.into())
                    }
                }),
            )
            .map_err(|e| format!("Could not save the page as PDF: {e}"))
        })
        .await
    }

    pub async fn capture_screenshot(app: &AppHandle, tab_id: &str, path: &str) -> Result<(), String> {
        let webview = webview_for_tab(app, tab_id)?;
        let out = PathBuf::from(path);
        run_on_webview(webview, move |platform| {
            let controller = platform.controller();
            let core = unsafe { controller.CoreWebView2() }.map_err(|e| e.to_string())?;
            let stream = unsafe { CreateStreamOnHGlobal(HGLOBAL::default(), true) }
                .map_err(|e| e.to_string())?;

            let stream_for_capture = stream.clone();
            CapturePreviewCompletedHandler::wait_for_async_operation(
                Box::new(move |handler| {
                    unsafe {
                        core.CapturePreview(
                            COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                            &stream_for_capture,
                            &handler,
                        )
                    }
                    .map_err(Into::into)
                }),
                Box::new(|hr| hr),
            )
            .map_err(|e| format!("Could not capture the page: {e}"))?;

            let mut stat = STATSTG::default();
            unsafe { stream.Stat(&mut stat, STATFLAG_NONAME) }.map_err(|e| e.to_string())?;
            let size = stat.cbSize as usize;
            if size == 0 {
                return Err("The page capture came back empty.".to_string());
            }
            unsafe { stream.Seek(0, STREAM_SEEK_SET, None) }.map_err(|e| e.to_string())?;
            let mut data = vec![0u8; size];
            let mut read = 0u32;
            let hr = unsafe {
                stream.Read(data.as_mut_ptr() as *mut core::ffi::c_void, size as u32, Some(&mut read))
            };
            if hr.is_err() {
                return Err(hr.message().to_string());
            }
            std::fs::write(&out, &data[..read as usize]).map_err(|e| e.to_string())
        })
        .await
    }
}
