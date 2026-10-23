import QRCode from 'qrcode'
import { describe, expect, it } from 'vitest'
import { money } from '@baaki/core/money'
import { qrDrawing, upiPayLink } from '@/lib/settle/upi'

describe('upiPayLink', () => {
  const base = {
    vpa: ' priya@okaxis ',
    payeeName: 'Priya',
    amount: money(123450n, 'INR'),
    groupName: 'Goa Trip',
  }

  it('fills in payee, exact amount, currency and note, as the site does', () => {
    const link = upiPayLink(base)
    expect(link).not.toBeNull()
    expect(link!.startsWith('upi://pay?')).toBe(true)
    const params = new URLSearchParams(link!.slice('upi://pay?'.length))
    expect(params.get('pa')).toBe('priya@okaxis')
    expect(params.get('pn')).toBe('Priya')
    expect(params.get('am')).toBe('1234.50')
    expect(params.get('cu')).toBe('INR')
    expect(params.get('tn')).toBe('Baaki Goa Trip')
  })

  it('keeps an amount past 2^53 exact', () => {
    const link = upiPayLink({ ...base, amount: money(9007199254740993n, 'INR') })
    expect(new URLSearchParams(link!.split('?')[1]).get('am')).toBe('90071992547409.93')
  })

  it('offers nothing it cannot pay', () => {
    expect(upiPayLink({ ...base, vpa: 'nope' })).toBeNull()
    expect(upiPayLink({ ...base, vpa: '' })).toBeNull()
    expect(upiPayLink({ ...base, amount: money(1000n, 'USD') })).toBeNull()
    expect(upiPayLink({ ...base, amount: money(0n, 'INR') })).toBeNull()
  })
})

/** Paint a drawing's path back onto a grid, to compare it with the module matrix. */
function paint(path: string, extent: number): boolean[] {
  const grid = new Array<boolean>(extent * extent).fill(false)
  const rect = /M(\d+) (\d+)h(\d+)v1h-(\d+)z/g
  let consumed = 0
  for (const match of path.matchAll(rect)) {
    const [whole, x, y, run, back] = match
    expect(run).toBe(back)
    consumed += whole.length
    for (let i = 0; i < Number(run); i += 1) {
      const at = Number(y) * extent + Number(x) + i
      expect(grid[at]).toBe(false)
      grid[at] = true
    }
  }
  // Nothing in the path that is not one of those rectangles.
  expect(consumed).toBe(path.length)
  return grid
}

describe('qrDrawing', () => {
  const text = upiPayLink({
    vpa: 'priya@okaxis',
    payeeName: 'Priya',
    amount: money(50000n, 'INR'),
    groupName: 'Flat',
  })!

  it('draws exactly the dark modules, inside a quiet zone', () => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
    const quiet = 2
    const drawing = qrDrawing(text, quiet)
    expect(drawing.extent).toBe(modules.size + quiet * 2)

    const grid = paint(drawing.path, drawing.extent)
    for (let y = 0; y < drawing.extent; y += 1) {
      for (let x = 0; x < drawing.extent; x += 1) {
        const inside =
          x >= quiet && y >= quiet && x < modules.size + quiet && y < modules.size + quiet
        const expected = inside
          ? Boolean(modules.data[(y - quiet) * modules.size + (x - quiet)])
          : false
        expect(grid[y * drawing.extent + x]).toBe(expected)
      }
    }
  })

  it('has the finder pattern a scanner looks for in the corner', () => {
    const quiet = 2
    const drawing = qrDrawing(text, quiet)
    const grid = paint(drawing.path, drawing.extent)
    const at = (x: number, y: number) => grid[(y + quiet) * drawing.extent + x + quiet]
    // The 7x7 finder: a dark ring, a light ring, a dark 3x3 centre.
    for (let i = 0; i < 7; i += 1) {
      expect(at(i, 0)).toBe(true)
      expect(at(i, 6)).toBe(true)
      expect(at(0, i)).toBe(true)
      expect(at(6, i)).toBe(true)
    }
    for (let i = 1; i < 6; i += 1) {
      expect(at(i, 1)).toBe(false)
      expect(at(1, i)).toBe(false)
    }
    expect(at(3, 3)).toBe(true)
  })

  it('merges runs, so the path stays short', () => {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
    const dark = Array.from(modules.data).filter(Boolean).length
    const rects = qrDrawing(text).path.split('M').length - 1
    expect(rects).toBeLessThan(dark)
  })
})
