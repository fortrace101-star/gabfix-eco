import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { receiptHtml, type ReceiptDocument } from '@/lib/receipt';

/** "LDY-00001" → "Gabfix-Laundry-LDY-00001.pdf". */
export function documentFileName(reference: string): string {
  const safe = reference.replace(/[^a-zA-Z0-9-_]/g, '-');
  return `Gabfix-Laundry-${safe}.pdf`;
}

/**
 * Web has no share sheet or writable sandbox, so the document opens in a print
 * view and the browser's "Save as PDF" produces the file.
 */
function printOnWeb(doc: ReceiptDocument): void {
  const printable = window.open('', '_blank');
  if (!printable) {
    throw new Error('Allow pop-ups to open the printable ticket, then choose Save as PDF.');
  }
  printable.document.open();
  printable.document.write(receiptHtml(doc));
  printable.document.close();
  printable.focus();
  printable.print();
}

/** Render and hand the ticket to the platform print/share surface. */
export async function shareDocument(doc: ReceiptDocument, reference: string): Promise<void> {
  if (Platform.OS === 'web') {
    printOnWeb(doc);
    return;
  }

  const { uri } = await Print.printToFileAsync({ html: receiptHtml(doc), base64: false });

  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: 'application/pdf',
      dialogTitle: documentFileName(reference),
      UTI: 'com.adobe.pdf',
    });
    return;
  }

  await Print.printAsync({ html: receiptHtml(doc) });
}
