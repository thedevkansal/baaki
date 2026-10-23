import type { ReactNode } from 'react'
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
  type ViewProps,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useColors } from '@/theme/theme'
import { radius, space, type as typeScale } from '@/theme/tokens'
import { Text } from './text'

/**
 * A full screen on paper, inside the safe area, scrolling when it has to.
 * Screens that manage their own list (a FlatList) pass `scroll={false}`.
 */
export function Screen({
  children,
  scroll = true,
  footer,
}: {
  children: ReactNode
  scroll?: boolean
  /** Pinned below the content, above the keyboard: the screen's main action. */
  footer?: ReactNode
}) {
  const colors = useColors()
  return (
    <SafeAreaView
      style={[styles.fill, { backgroundColor: colors.paper }]}
      edges={['top', 'bottom']}
    >
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {scroll ? (
          <ScrollView
            contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        ) : (
          <View style={styles.fill}>{children}</View>
        )}
        {footer ? <View style={styles.footer}>{footer}</View> : null}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

/** A hairline, the only divider in the system. */
export function Rule({ style, ...rest }: ViewProps) {
  const colors = useColors()
  return (
    <View
      {...rest}
      style={[{ height: StyleSheet.hairlineWidth, backgroundColor: colors.rule }, style]}
    />
  )
}

/** A raised surface for grouping, with a hairline edge rather than a shadow. */
export function Card({ style, ...rest }: ViewProps) {
  const colors = useColors()
  return (
    <View
      {...rest}
      style={[
        styles.card,
        { backgroundColor: colors.paperRaised, borderColor: colors.rule },
        style,
      ]}
    />
  )
}

export interface FieldProps extends TextInputProps {
  label: string
  /** Shown under the input in plum when something is wrong with it. */
  error?: string
  /** Mono for amounts and UPI IDs, where every character matters. */
  mono?: boolean
}

/** A labelled text input. */
export function Field({ label, error, mono, style, ...rest }: FieldProps) {
  const colors = useColors()
  return (
    <View style={styles.field}>
      <Text variant="label" tone="muted">
        {label}
      </Text>
      <TextInput
        placeholderTextColor={colors.muted}
        selectionColor={colors.ink}
        {...rest}
        style={[
          mono ? typeScale.mono : typeScale.body,
          styles.input,
          {
            color: colors.ink,
            borderColor: error ? colors.neg : colors.rule,
            backgroundColor: colors.paperRaised,
          },
          style,
        ]}
      />
      {error ? (
        <Text variant="small" tone="neg">
          {error}
        </Text>
      ) : null}
    </View>
  )
}

/**
 * A bottom sheet: a modal that slides up over a scrim, dismissed by tapping
 * the scrim or the back button. The site's sheets are the same shape.
 */
export function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean
  onClose: () => void
  title?: string
  children: ReactNode
}) {
  const colors = useColors()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.scrim }]}
        onPress={onClose}
        accessibilityLabel="Close"
      />
      <KeyboardAvoidingView
        style={styles.sheetWrap}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        pointerEvents="box-none"
      >
        <SafeAreaView
          edges={['bottom']}
          style={[
            styles.sheet,
            { backgroundColor: colors.paper, borderColor: colors.rule },
          ]}
        >
          {title ? (
            <Text variant="heading" style={styles.sheetTitle}>
              {title}
            </Text>
          ) : null}
          <ScrollView keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </SafeAreaView>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: space.xl, gap: space.lg },
  footer: { paddingHorizontal: space.xl, paddingVertical: space.md, gap: space.sm },
  card: {
    padding: space.lg,
    borderRadius: radius.card,
    borderWidth: StyleSheet.hairlineWidth,
    gap: space.sm,
  },
  field: { gap: space.xs },
  input: {
    minHeight: 48,
    paddingHorizontal: space.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.hair,
  },
  sheetWrap: { flex: 1, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderWidth: StyleSheet.hairlineWidth,
    padding: space.xl,
    gap: space.lg,
  },
  sheetTitle: { marginBottom: space.sm },
})
