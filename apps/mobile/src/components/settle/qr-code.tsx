import { useMemo } from 'react'
import Svg, { Path, Rect } from 'react-native-svg'
import { useColors, useIsDark } from '@/theme/theme'
import { qrDrawing } from '@/lib/settle/upi'

/**
 * A UPI QR, drawn with react-native-svg from `qrcode`'s module matrix.
 *
 * Drawn rather than rendered to an image so it takes the theme's own colours:
 * ink on raised paper, as on the site. Scanners read light-on-dark codes poorly, so in the
 * dark theme the square is still dark modules on a light ground: ink and paper
 * swap, which keeps it inside the six colours.
 */
export function QrCode({
  value,
  size,
  label,
}: {
  value: string
  size: number
  label: string
}) {
  const colors = useColors()
  const drawing = useMemo(() => qrDrawing(value), [value])
  const dark = useIsDark()
  const ground = dark ? colors.ink : colors.paperRaised
  const modules = dark ? colors.paper : colors.ink
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${drawing.extent} ${drawing.extent}`}
      accessibilityRole="image"
      accessibilityLabel={label}
    >
      <Rect width={drawing.extent} height={drawing.extent} fill={ground} />
      <Path d={drawing.path} fill={modules} />
    </Svg>
  )
}
