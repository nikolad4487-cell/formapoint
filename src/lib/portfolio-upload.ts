import { invoke } from './supabase';
import { transferPortfolioFile, type PortfolioCapability } from './portfolio-transfer';
export async function uploadPortfolioFile(
  file: File,
  title: string,
  description: string,
  onProgress: (sent: number, total: number) => void,
  signal: AbortSignal,
) {
  const cap = await invoke<PortfolioCapability & { uploadId: string }>('admin-tools', {
    action: 'portfolio-upload-start',
    name: file.name,
    size: file.size,
    title,
    description,
  });
  let transferred = false;
  try {
    await transferPortfolioFile(file, cap, onProgress, signal);
    transferred = true;
    return await invoke('admin-tools', {
      action: 'portfolio-upload-complete',
      upload_id: cap.uploadId,
    });
  } catch (error) {
    if (transferred && !signal.aborted) {
      try {
        return await invoke('admin-tools', {
          action: 'portfolio-upload-complete',
          upload_id: cap.uploadId,
        });
      } catch {}
    }
    await invoke('admin-tools', {
      action: 'portfolio-upload-cancel',
      upload_id: cap.uploadId,
    }).catch(() => {});
    throw error;
  }
}
