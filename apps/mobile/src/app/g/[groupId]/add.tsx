import { router, useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import { Alert, Keyboard, Pressable, StyleSheet, View, type TextStyle } from 'react-native'
import {
  Chip,
  ChipRow,
  Choice,
  DateField,
  InitialToggle,
  RowInput,
  SectionLabel,
} from '@/components/bill/controls'
import { Keypad } from '@/components/bill/keypad'
import { Button, Field, Screen, Text } from '@/components/ui'
import { localToday, shiftDay } from '@/lib/bill/dates'
import {
  billFromExpense,
  buildDraft,
  deriveBill,
  emptyBill,
  saveLabel,
  withMultiPayer,
  withSpentCurrency,
  type BillContext,
  type BillForm,
} from '@/lib/bill/form'
import { displayExpression } from '@/lib/bill/keypad'
import { useColors } from '@/theme/theme'
import { fonts, radius, space } from '@/theme/tokens'
import { formatMoney } from '@baaki/core/format'
import { SUPPORTED_CURRENCIES } from '@baaki/core/fx'
import { zero, type Money } from '@baaki/core/money'
import { REPEAT_LABELS, type Repeat } from '@baaki/core/recurring'
import { SPLIT_MODES } from '@baaki/core/split'
import { addExpense, deleteExpense, updateExpense } from '@baaki/core/store/store'
import type { Expense, Person } from '@baaki/core/store/types'
import { CATEGORIES } from '@baaki/core/store/types'
import { useGroupLedger } from '@baaki/core/store/use-store'

/** Back to the group: the screen it was opened from, or the group itself after a deep link. */
function leave(groupId: string) {
  if (router.canGoBack()) router.back()
  else router.replace({ pathname: '/g/[groupId]', params: { groupId } })
}

/**
 * Add a bill to a group, or edit one with `?expenseId=`.
 *
 * The site's add-expense sheet as a screen: the same fields, rules and words, with the amount
 * typed on a calculator keypad and Save at the bottom under the thumb. Everything worked out
 * from the form lives in `lib/bill/form.ts`; this file only draws it.
 */
export default function AddBill() {
  const { groupId, expenseId } = useLocalSearchParams<{
    groupId: string
    expenseId?: string
  }>()
  const ledger = useGroupLedger(groupId)
  const { group, members, me, expenses } = ledger
  const existing = expenseId ? expenses.find((e) => e.id === expenseId) : undefined

  if (!group) {
    return <Gone groupId={groupId} message="This group is not on this phone any more." />
  }
  if (expenseId && !existing) {
    return (
      <Gone groupId={groupId} message="This bill is gone. Someone may have deleted it." />
    )
  }

  return (
    <BillEditor
      // A different bill is a fresh form, never the last one's state.
      key={existing?.id ?? 'new'}
      groupId={groupId}
      currency={group.currency}
      shared={Boolean(group.shared)}
      members={members}
      nameOf={ledger.nameOf}
      defaultPayerId={me?.id ?? members[0]?.id ?? ''}
      splitSeed={expenses.length}
      existing={existing}
    />
  )
}

function Gone({ groupId, message }: { groupId: string; message: string }) {
  return (
    <Screen footer={<Button label="Back" block onPress={() => leave(groupId)} />}>
      <Text variant="title">Nothing to edit</Text>
      <Text tone="muted">{message}</Text>
    </Screen>
  )
}

function BillEditor({
  groupId,
  currency,
  shared,
  members,
  nameOf,
  defaultPayerId,
  splitSeed,
  existing,
}: {
  groupId: string
  currency: string
  shared: boolean
  members: Person[]
  nameOf: (personId: string) => string
  defaultPayerId: string
  splitSeed: number
  existing?: Expense
}) {
  const colors = useColors()
  const memberIds = useMemo(() => members.map((m) => m.id), [members])
  const ctx: BillContext = useMemo(
    () => ({ groupId, currency, memberIds, splitSeed }),
    [groupId, currency, memberIds, splitSeed],
  )

  // Seeded once from the bill being edited, or empty; later changes to the stored bill (a
  // pull) do not overwrite what is being typed.
  const [form, setForm] = useState<BillForm>(() =>
    existing
      ? billFromExpense(existing, ctx, defaultPayerId)
      : emptyBill(ctx, defaultPayerId, localToday()),
  )
  // Open straight away for a new bill, whose amount is the first thing anyone types.
  const [keypadOpen, setKeypadOpen] = useState(!existing)

  const view = useMemo(() => deriveBill(form, ctx), [form, ctx])
  const set = (patch: Partial<BillForm>) => setForm((current) => ({ ...current, ...patch }))
  const closeKeypad = () => setKeypadOpen(false)

  const save = () => {
    const result = buildDraft(form, ctx, existing)
    if (!result.ok) return
    if (existing) updateExpense(existing.id, result.draft)
    else addExpense(result.draft)
    leave(groupId)
  }

  const confirmDelete = () => {
    if (!existing) return
    Alert.alert(
      'Delete this bill?',
      shared
        ? 'It is taken off for everyone in the group, and balances change with it.'
        : 'Balances change with it. This cannot be undone.',
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            deleteExpense(existing.id)
            leave(groupId)
          },
        },
      ],
    )
  }

  const shareText = (amount: Money | undefined, on: boolean, style: TextStyle) => (
    <Text
      variant="mono"
      tabular
      tone={on ? 'ink' : 'muted'}
      style={style}
      numberOfLines={1}
    >
      {formatMoney(amount ?? zero(currency))}
    </Text>
  )

  const valueInput = (id: string, name: string) => {
    const mode = form.mode
    return (
      <RowInput
        value={form.splitValues[id] ?? ''}
        onChangeText={(text) => set({ splitValues: { ...form.splitValues, [id]: text } })}
        onFocus={closeKeypad}
        placeholder={mode === 'shares' ? '1' : '0'}
        // Android's "numeric" keyboard has a minus sign, which only adjustments need.
        keyboardType={
          mode === 'shares'
            ? 'number-pad'
            : mode === 'adjustment'
              ? 'numeric'
              : 'decimal-pad'
        }
        accessibilityLabel={`${SPLIT_MODES.find((m) => m.value === mode)?.label} for ${name}`}
      />
    )
  }

  return (
    <Screen
      footer={
        <>
          {view.blockReason ? (
            <Text variant="small" tone="muted" style={styles.center}>
              {view.blockReason}
            </Text>
          ) : null}
          <Button
            label={saveLabel(Boolean(existing), view.total)}
            block
            disabled={!view.canSave}
            onPress={save}
          />
        </>
      }
    >
      <View style={styles.header}>
        <Text variant="title" style={styles.grow}>
          {existing ? 'Edit this bill' : 'Add an expense'}
        </Text>
        <Button kind="bare" label="Cancel" onPress={() => leave(groupId)} />
      </View>

      <Field
        label="What was it for"
        value={form.description}
        maxLength={200}
        onChangeText={(description) => set({ description })}
        onFocus={closeKeypad}
        placeholder="Dinner at Sagar"
        returnKeyType="done"
      />

      {/* ---------------------------------------------------------- amount */}
      <View style={styles.block}>
        <SectionLabel
          right={
            keypadOpen ? (
              <Button kind="bare" label="Done" onPress={closeKeypad} />
            ) : undefined
          }
        >
          Amount
        </SectionLabel>
        <View style={styles.amountRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Amount: ${form.amountText || 'empty'}`}
            accessibilityHint="Opens the calculator keypad"
            onPress={() => {
              Keyboard.dismiss()
              setKeypadOpen(true)
            }}
            style={[
              styles.amount,
              {
                borderColor: view.amountError
                  ? colors.neg
                  : keypadOpen
                    ? colors.ink
                    : colors.rule,
                backgroundColor: colors.paperRaised,
              },
            ]}
          >
            <Text
              style={styles.amountText}
              tone={form.amountText ? 'ink' : 'muted'}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {form.amountText ? displayExpression(form.amountText) : '450+120×2'}
            </Text>
          </Pressable>
          <Choice
            compact
            title="Currency spent in"
            value={form.spentCurrency}
            options={SUPPORTED_CURRENCIES}
            onChange={(code) =>
              setForm((current) => withSpentCurrency(current, code, currency))
            }
          />
        </View>
        {view.amountError ? (
          <Text variant="small" tone="neg">
            {view.amountError}
          </Text>
        ) : (
          <Text variant="small" tone="muted">
            {view.amountHint}
          </Text>
        )}
        {keypadOpen ? (
          <Keypad
            value={form.amountText}
            currency={form.spentCurrency}
            onChange={(amountText) => set({ amountText })}
          />
        ) : null}
      </View>

      {view.isForeign ? (
        <View style={styles.block}>
          <Field
            label={`Rate: 1 ${form.spentCurrency} in ${currency}`}
            value={form.rate}
            onChangeText={(rate) => set({ rate })}
            onFocus={closeKeypad}
            placeholder="88"
            keyboardType="decimal-pad"
            mono
            error={view.rateError}
          />
          {view.rateError ? null : (
            <Text variant="small" tone="muted">
              {view.rateHint}
            </Text>
          )}
        </View>
      ) : null}

      {/* ---------------------------------------------------------- repeats */}
      <View style={styles.block}>
        <SectionLabel>Repeats</SectionLabel>
        <ChipRow>
          {(['none', 'weekly', 'monthly'] as const).map((value) => (
            <Chip
              key={value}
              label={value === 'none' ? 'One off' : REPEAT_LABELS[value as Repeat]}
              on={form.repeat === value}
              onPress={() => set({ repeat: value })}
            />
          ))}
        </ChipRow>
        <Text variant="small" tone="muted">
          {form.repeat === 'none'
            ? 'Rent, a subscription, anything that comes back.'
            : 'Baaki will offer to add each one when it falls due. It never adds a bill on its own.'}
        </Text>
      </View>

      <Choice
        label="Category"
        title="Category"
        value={form.category}
        options={CATEGORIES}
        onChange={(category) => set({ category })}
      />

      <DateField
        value={form.occurredOn}
        onChange={(occurredOn) => set({ occurredOn })}
        onStep={(days) => set({ occurredOn: shiftDay(form.occurredOn, days) })}
        onToday={() => set({ occurredOn: localToday() })}
        error={view.dateError}
      />

      {/* ---------------------------------------------------------- payers */}
      <View style={styles.block}>
        <SectionLabel
          right={
            <Button
              kind="bare"
              label={form.multiPayer ? 'One person paid' : 'More than one person paid'}
              onPress={() =>
                setForm((current) =>
                  withMultiPayer(current, !current.multiPayer, view.total),
                )
              }
            />
          }
        >
          Paid by
        </SectionLabel>

        {!form.multiPayer ? (
          <ChipRow>
            {members.map((member) => (
              <Chip
                key={member.id}
                label={nameOf(member.id)}
                on={form.payerId === member.id}
                onPress={() => set({ payerId: member.id })}
              />
            ))}
          </ChipRow>
        ) : (
          <View style={styles.rows}>
            {members.map((member) => (
              <View key={member.id} style={styles.personRow}>
                <Text style={styles.grow} numberOfLines={1}>
                  {nameOf(member.id)}
                </Text>
                <RowInput
                  value={form.payerAmounts[member.id] ?? ''}
                  onChangeText={(text) =>
                    set({ payerAmounts: { ...form.payerAmounts, [member.id]: text } })
                  }
                  onFocus={closeKeypad}
                  placeholder="0"
                  keyboardType="decimal-pad"
                  accessibilityLabel={`Amount paid by ${nameOf(member.id)}`}
                />
              </View>
            ))}
            {view.payerError ? (
              <Text variant="small" tone="neg">
                {view.payerError}
              </Text>
            ) : null}
          </View>
        )}
      </View>

      {/* ---------------------------------------------------------- split */}
      <View style={styles.block}>
        <SectionLabel>Split</SectionLabel>
        <ChipRow>
          {SPLIT_MODES.map((m) => (
            <Chip
              key={m.value}
              label={m.label}
              on={form.mode === m.value}
              onPress={() => set({ mode: m.value })}
            />
          ))}
        </ChipRow>
        <Text variant="small" tone="muted">
          {SPLIT_MODES.find((m) => m.value === form.mode)?.hint}
        </Text>

        <View style={styles.rows}>
          {members.map((member) => {
            const name = nameOf(member.id)
            const on = form.included[member.id] ?? false
            const share = view.split?.shares.find((s) => s.ref === member.id)
            const typing = form.mode !== 'equal'
            return (
              <View key={member.id} style={styles.personRow}>
                <InitialToggle
                  name={name}
                  on={on}
                  onPress={() => set({ included: { ...form.included, [member.id]: !on } })}
                />
                {/*
                 * With a box to type in, the share moves under the name, so a phone's width
                 * still leaves room for the name.
                 */}
                <View style={styles.grow}>
                  <Text
                    tone={on ? 'ink' : 'muted'}
                    style={!on && styles.struck}
                    numberOfLines={1}
                  >
                    {name}
                  </Text>
                  {typing ? shareText(share?.amount, on, styles.shareUnder) : null}
                </View>
                {typing && on ? valueInput(member.id, name) : null}
                {typing ? null : shareText(share?.amount, on, styles.share)}
              </View>
            )
          })}
        </View>

        {view.split?.error ? (
          <Text variant="small" tone="neg">
            {view.split.error}
          </Text>
        ) : null}
        {view.sharesTotal ? (
          <Text variant="label" tone="muted">
            adds up to {formatMoney(view.sharesTotal)}
          </Text>
        ) : null}
      </View>

      {existing ? (
        <Button
          kind="quiet"
          danger
          label="Delete this bill"
          block
          onPress={confirmDelete}
        />
      ) : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  grow: { flex: 1, minWidth: 0 },
  center: { textAlign: 'center' },
  block: { gap: space.sm },
  amountRow: { flexDirection: 'row', gap: space.sm, alignItems: 'center' },
  amount: {
    flex: 1,
    minHeight: 48,
    paddingHorizontal: space.md,
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: radius.hair,
  },
  amountText: { fontFamily: fonts.mono, fontSize: 26, lineHeight: 34 },
  rows: { gap: space.sm },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  struck: { textDecorationLine: 'line-through' },
  share: { textAlign: 'right' },
  shareUnder: { fontSize: 12, lineHeight: 16 },
})
