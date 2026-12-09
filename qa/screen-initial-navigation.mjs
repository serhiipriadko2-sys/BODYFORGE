// Send the first navigation of an owned disposable tab exactly once.
// A lost acknowledgement is not proof of failure or success: only a fresh
// document proof may resolve this one typed transport ambiguity.
export async function navigateInitialScreen(navigate, proveFresh) {
  let result;
  try {
    result = await navigate();
  } catch (error) {
    if (!(error instanceof Error) || error.screenCdp?.kind !== 'timeout' ||
        error.screenCdp?.method !== 'Page.navigate') throw error;
    try {
      if (await proveFresh() === true) return 'read-back';
    } catch { /* Preserve the original unresolved transport failure. */ }
    throw error;
  }
  if (!result || typeof result.frameId !== 'string' || !result.frameId ||
      result.errorText || result.isDownload) throw Error('Initial screen navigation failed');
  if (await proveFresh() !== true) throw Error('Initial screen freshness unconfirmed');
  return 'acknowledged';
}
