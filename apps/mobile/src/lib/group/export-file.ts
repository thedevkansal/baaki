import { File, Paths } from 'expo-file-system'
import * as Sharing from 'expo-sharing'
import { buildGroupCsv, csvFilename, type ExportInput } from '@baaki/core/export'

/**
 * Write a group's CSV to the cache and hand it to Android's share sheet, which
 * is where "save to Files", Drive and email all live. The cache is the right
 * place: the file only has to exist until the share is done, and the system can
 * clear it after.
 *
 * Returns false when the phone has no share target at all, so the screen can
 * say so rather than appear to do nothing.
 */
export async function shareGroupCsv(input: ExportInput): Promise<boolean> {
  if (!(await Sharing.isAvailableAsync())) return false
  const file = new File(Paths.cache, csvFilename(input.groupName))
  file.create({ overwrite: true })
  // A BOM, as on the site, so Excel opens rupee symbols and other scripts correctly.
  file.write('﻿' + buildGroupCsv(input))
  await Sharing.shareAsync(file.uri, {
    mimeType: 'text/csv',
    dialogTitle: `Export ${input.groupName}`,
    UTI: 'public.comma-separated-values-text',
  })
  return true
}
