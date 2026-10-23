import QRCode from 'qrcode'
import type { Money } from '@baaki/core/money'
import { buildUpiLink, isValidVpa } from '@baaki/core/upi/link'

/**
 * The `upi://pay` link for a payment, or null when there is none to offer.
 *
 * The same link the site's Android route builds: the generic `upi://` intent,
 * which opens Android's chooser with the payee (`pa`, `pn`), the exact amount
 * (`am`, from bigint minor units, never a float), `cu=INR` and a note (`tn`)
 * already filled in. UPI settles in rupees only, and an invalid UPI ID or a
 * zero amount has nothing to pay, so those give null rather than a broken link.
 */
export function upiPayLink(input: {
  vpa: string
  payeeName: string
  amount: Money
  groupName: string
}): string | null {
  const vpa = input.vpa.trim()
  if (!isValidVpa(vpa) || input.amount.currency !== 'INR' || input.amount.minor <= 0n) {
    return null
  }
  return buildUpiLink({
    vpa,
    payeeName: input.payeeName,
    amount: input.amount,
    note: `Baaki ${input.groupName}`,
    app: 'any',
  })
}

/** A QR code as one SVG path, in module units, with its quiet zone. */
export interface QrDrawing {
  /** Width and height of the whole square, quiet zone included. */
  extent: number
  /** The dark modules, one `M x y h n v1 h -n z` rectangle per horizontal run. */
  path: string
}

/**
 * Draw a QR code for `text` as a single path.
 *
 * `QRCode.create` is synchronous and returns the raw module matrix, so the code
 * renders in the same pass as everything else, as on the site. Runs of dark
 * modules in a row are merged into one rectangle, which keeps the path short
 * enough for react-native-svg to draw without a hitch. Error correction is M,
 * the site's level: plenty for a phone screen, and a smaller code than Q or H.
 */
export function qrDrawing(text: string, quiet = 2): QrDrawing {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
  const size = modules.size
  const parts: string[] = []
  for (let y = 0; y < size; y += 1) {
    let x = 0
    while (x < size) {
      if (!modules.data[y * size + x]) {
        x += 1
        continue
      }
      const start = x
      while (x < size && modules.data[y * size + x]) x += 1
      const run = x - start
      parts.push(`M${start + quiet} ${y + quiet}h${run}v1h-${run}z`)
    }
  }
  return { extent: size + quiet * 2, path: parts.join('') }
}
