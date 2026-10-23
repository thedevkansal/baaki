import { router, useLocalSearchParams } from 'expo-router'
import { useMemo, useState } from 'react'
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import {
  Avatar,
  ConfirmRow,
  Segmented,
  SectionLabel,
  ScreenHeader,
  SettingsButton,
  Tag,
  groupStyles,
} from '@/components/group/bits'
import { BalanceBeam } from '@/components/group/balance-beam'
import { GroupCharts } from '@/components/group/group-charts'
import { Amount, Button, Card, Field, Rule, Screen, Sheet, Text } from '@/components/ui'
import { api, sync } from '@/lib/api'
import {
  buildActivity,
  canUndoSettlement,
  dueSeries,
  expenseTotal,
  filterActivity,
  myTransfers,
  settlementStatusLabel,
  settlementTitle,
  shareOf,
} from '@/lib/group/activity'
import { netCaption } from '@/lib/group/beam'
import { calmError } from '@/lib/group/errors'
import { explainTransfer } from '@/lib/group/why'
import { useColors } from '@/theme/theme'
import { space } from '@/theme/tokens'
import { formatMoney } from '@baaki/core/format'
import { money } from '@baaki/core/money'
import { describeDue } from '@baaki/core/recurring'
import {
  addDueOccurrences,
  addPerson,
  deleteSettlement,
  setSettlementStatus,
} from '@baaki/core/store/store'
import type { Settlement } from '@baaki/core/store/types'
import { personIdOf, useGroupLedger } from '@baaki/core/store/use-store'

type Tab = 'people' | 'activity' | 'charts'

/**
 * One group: your net and the balance beam, who to settle with and why, the
 * payments waiting on somebody, and People / Activity / Charts underneath. The
 * site's group page, laid out for a thumb: the main action, adding a bill, sits
 * at the bottom.
 *
 * Pull down to refresh a shared group from the server. Background polling and
 * catching up on foreground belong to the sync runner (PLAN.md 2.6), not here.
 */
export default function GroupScreen() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>()
  const ledger = useGroupLedger(groupId)
  const colors = useColors()

  const [tab, setTab] = useState<Tab>('people')
  const [focused, setFocused] = useState<string | null>(null)
  const [why, setWhy] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [answering, setAnswering] = useState<string | null>(null)
  const [addingPerson, setAddingPerson] = useState(false)
  const [newName, setNewName] = useState('')
  const [clearing, setClearing] = useState<string | null>(null)

  const { group, members, myId, expenses, settlements, yourNet, yourSplit } = ledger

  // Above the not-found return: hooks run in the same order on every render.
  // TODO(2.6): useGroupSync(groupId, shared) from '@/lib/use-sync', i.e.
  // useGroupSync(groupId, Boolean(group?.shared)), wired at merge.

  const activity = useMemo(
    () => buildActivity(expenses, settlements),
    [expenses, settlements],
  )
  const visible = filterActivity(activity, query, ledger.nameOf)

  if (!group) {
    return (
      <Screen>
        <ScreenHeader title="" backLabel="Back to your groups" />
        <View style={styles.notFound}>
          <Text variant="title">Group not found</Text>
          <Text tone="muted">It may have been deleted, or stored on another device.</Text>
          <Button label="Back to your groups" onPress={() => router.replace('/')} />
        </View>
      </Screen>
    )
  }

  const currency = group.currency
  const shared = Boolean(group.shared)
  const fmt = (minor: bigint | string) => formatMoney(money(BigInt(minor), currency))
  const pending = settlements.filter((s) => s.status === 'proposed')
  /**
   * Payments the payee said did not arrive. "Not yet" has to come back to the
   * person who said they paid, or it is a dead end: the balance never moved and
   * the only person who can do anything about it never finds out.
   */
  const disputed = settlements.filter((s) => s.status === 'disputed' && s.fromId === myId)
  const due = dueSeries(expenses, new Date().toISOString().slice(0, 10))
  const mine = myTransfers(ledger.transfers, myId, personIdOf)
  const focusedPerson = yourSplit.find((s) => s.person.id === focused)

  const refresh = async () => {
    setRefreshing(true)
    setNotice(null)
    try {
      await sync.pull(groupId)
    } catch (error) {
      setNotice(calmError(error))
    } finally {
      setRefreshing(false)
    }
  }

  /**
   * Answer a payment somebody says they made. On a shared group the server
   * decides, because it is the only party that can tell who is asking; the
   * local write happens only once it has said yes, so a refused answer never
   * shows as an accepted one.
   */
  const answer = async (id: string, verdict: Settlement['status']) => {
    setNotice(null)
    if (shared) {
      setAnswering(id)
      try {
        const result =
          verdict === 'proposed'
            ? await api.reproposeSettlement(groupId, id)
            : await api.answerSettlement(groupId, id, verdict)
        if (!result.ok) {
          setNotice(result.message ?? 'That could not be recorded.')
          return
        }
      } catch (error) {
        setNotice(calmError(error))
        return
      } finally {
        setAnswering(null)
      }
    }
    setSettlementStatus(id, verdict)
  }

  const undoPayment = (settlement: Settlement) => {
    Alert.alert(
      'Undo this payment?',
      `${settlementTitle(settlement, myId, ledger.nameOf)} ${fmt(settlement.minor)}. Undoing it puts the balance back as it was.`,
      [
        { text: 'Keep it', style: 'cancel' },
        {
          text: 'Undo',
          style: 'destructive',
          onPress: () => deleteSettlement(settlement.id),
        },
      ],
    )
  }

  const explanation =
    why !== null && ledger.transfers[why] && ledger.provenance[why]
      ? explainTransfer({
          transfer: ledger.transfers[why],
          provenance: ledger.provenance[why],
          transferCount: ledger.transfers.length,
          pairwiseCount: ledger.pairwiseCount,
          nameOf: ledger.nameOf,
        })
      : null

  return (
    <Screen
      scroll={false}
      footer={
        <Button
          label="Add a bill"
          block
          onPress={() => router.push({ pathname: '/g/[groupId]/add', params: { groupId } })}
        />
      }
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          shared ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refresh}
              colors={[colors.ink]}
              tintColor={colors.ink}
              progressBackgroundColor={colors.paperRaised}
            />
          ) : undefined
        }
      >
        <ScreenHeader
          title={group.name}
          backLabel="All groups"
          right={
            <>
              <Button
                label="Invite"
                kind="bare"
                onPress={() =>
                  router.push({ pathname: '/g/[groupId]/settings', params: { groupId } })
                }
              />
              <SettingsButton
                onPress={() =>
                  router.push({ pathname: '/g/[groupId]/settings', params: { groupId } })
                }
              />
            </>
          }
        />

        {notice && (
          <Text variant="small" tone="neg">
            {notice}
          </Text>
        )}

        <Card style={styles.beamCard}>
          <BalanceBeam
            currency={currency}
            segments={yourSplit.map(({ person, amount }) => ({
              id: person.id,
              label: person.name,
              amount,
            }))}
            selectedId={focused}
            onSelect={setFocused}
            caption={netCaption(yourNet, expenses.length)}
          />

          {focusedPerson && (
            <View style={[styles.focus, { backgroundColor: colors.paper }]}>
              <Text variant="small">
                {focusedPerson.amount.minor < 0n
                  ? `You owe ${focusedPerson.person.name} `
                  : `${focusedPerson.person.name} owes you `}
                <Text variant="mono" tone={focusedPerson.amount.minor < 0n ? 'neg' : 'pos'}>
                  {fmt(
                    focusedPerson.amount.minor < 0n
                      ? -focusedPerson.amount.minor
                      : focusedPerson.amount.minor,
                  )}
                </Text>
              </Text>
            </View>
          )}

          {mine.map(({ transfer, index }) => {
            const to = ledger.personOf(personIdOf(transfer.to))
            if (!to) return null
            return (
              <View
                key={`${transfer.from}-${transfer.to}`}
                style={[styles.settleRow, { borderColor: colors.rule }]}
              >
                <View style={styles.between}>
                  <Text variant="small" numberOfLines={1} style={groupStyles.grow}>
                    Settle with <Text variant="bodyStrong">{to.name}</Text>
                  </Text>
                  <Text variant="mono" tone="neg">
                    {formatMoney(transfer.amount)}
                  </Text>
                </View>
                <View style={groupStyles.row}>
                  <View style={groupStyles.grow}>
                    <Button
                      label="Settle up"
                      block
                      onPress={() =>
                        router.push({
                          pathname: '/g/[groupId]/settle',
                          params: { groupId, with: to.id },
                        })
                      }
                    />
                  </View>
                  <Button label="Why this?" kind="quiet" onPress={() => setWhy(index)} />
                </View>
              </View>
            )
          })}
        </Card>

        {due.map(({ template, due: dates }) => (
          <Card key={template.id}>
            <Text variant="small">
              <Text variant="bodyStrong">{template.description}</Text> repeats.{' '}
              {describeDue(dates.length, template.repeat!)}.
            </Text>
            <Button
              label={`Add ${dates.length === 1 ? 'it' : `all ${dates.length}`}`}
              onPress={() => addDueOccurrences(template.id, dates)}
            />
          </Card>
        ))}

        {disputed.map((s) => (
          <View
            key={s.id}
            style={[
              styles.panel,
              { borderColor: colors.neg, backgroundColor: colors.negWash },
            ]}
          >
            <Text variant="small">
              <Text variant="bodyStrong">{ledger.nameOf(s.toId)}</Text> says the{' '}
              {fmt(s.minor)} has not arrived. Nothing moved.
            </Text>
            {clearing === s.id ? (
              <ConfirmRow
                label="Clear it"
                onCancel={() => setClearing(null)}
                onConfirm={() => {
                  setClearing(null)
                  deleteSettlement(s.id)
                }}
              />
            ) : (
              <View style={groupStyles.row}>
                <Button label="Clear it" kind="quiet" onPress={() => setClearing(s.id)} />
                <Button
                  label="Ask again"
                  busy={answering === s.id}
                  onPress={() => answer(s.id, 'proposed')}
                />
              </View>
            )}
          </View>
        ))}

        {pending.length > 0 && (
          <View style={groupStyles.stack}>
            {pending.map((s) => {
              const iPaid = s.fromId === myId
              const paidMe = s.toId === myId
              return (
                <Card key={s.id}>
                  <Text variant="small">
                    {iPaid
                      ? `You paid ${ledger.nameOf(s.toId)} ${fmt(s.minor)}. Waiting for them to confirm.`
                      : paidMe
                        ? `${ledger.nameOf(s.fromId)} says they paid you ${fmt(s.minor)}.`
                        : `${ledger.nameOf(s.fromId)} says they paid ${ledger.nameOf(s.toId)} ${fmt(s.minor)}.`}
                  </Text>
                  {/**
                   * Confirming is the payee's alone. In a shared group nobody
                   * else is offered it, and the server refuses it anyway. A group
                   * still on one device is the exception: there is no other
                   * phone to press it, so this one records what it was told.
                   */}
                  {paidMe ? (
                    <View style={groupStyles.row}>
                      <Button
                        label="Not yet"
                        kind="quiet"
                        disabled={answering === s.id}
                        onPress={() => answer(s.id, 'disputed')}
                      />
                      <View style={groupStyles.grow}>
                        <Button
                          label="Confirm"
                          block
                          busy={answering === s.id}
                          onPress={() => answer(s.id, 'confirmed')}
                        />
                      </View>
                    </View>
                  ) : iPaid ? (
                    <Button
                      label="Undo"
                      kind="quiet"
                      onPress={() => deleteSettlement(s.id)}
                    />
                  ) : !shared ? (
                    <Button
                      label={`${ledger.nameOf(s.toId)} told me`}
                      kind="quiet"
                      onPress={() => setSettlementStatus(s.id, 'confirmed')}
                    />
                  ) : null}
                </Card>
              )
            })}
            {!shared && pending.some((s) => s.toId !== myId) && (
              <Text variant="small" tone="muted">
                This group is only on this device, so a payment between two other people
                moves when you record that it did. Share the group and each person answers
                for themselves.
              </Text>
            )}
            {shared && pending.some((s) => s.fromId === myId) && (
              <Text variant="small" tone="muted">
                Nothing moves until they confirm it on their own phone.
              </Text>
            )}
          </View>
        )}

        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'people', label: 'People' },
            { value: 'activity', label: `Activity (${activity.length})` },
            { value: 'charts', label: 'Charts' },
          ]}
        />

        {tab === 'people' && (
          <View style={groupStyles.stack}>
            <SectionLabel>Everyone&rsquo;s standing with the whole group</SectionLabel>
            {ledger.balances.map(({ person, net }) => (
              <Pressable
                key={person.id}
                accessibilityRole="button"
                accessibilityLabel={`${person.name}, ${formatMoney(net)}`}
                onPress={() =>
                  router.push({
                    pathname: '/g/[groupId]/person/[personId]',
                    params: { groupId, personId: person.id },
                  })
                }
                style={({ pressed }) => [
                  groupStyles.listRow,
                  { borderColor: pressed ? colors.ink : colors.rule },
                ]}
              >
                <Avatar name={person.name} />
                <View style={[groupStyles.grow, groupStyles.row]}>
                  <Text variant="small" numberOfLines={1} style={styles.shrink}>
                    {person.name}
                  </Text>
                  {person.id === myId && <Tag label="you" />}
                  {shared && (group.admins ?? []).includes(person.id) && (
                    <Tag label="admin" />
                  )}
                </View>
                <Amount variant="mono" value={net} signedTone />
              </Pressable>
            ))}
            <Button
              label="Add someone"
              kind="quiet"
              onPress={() => setAddingPerson(true)}
            />
          </View>
        )}

        {tab === 'activity' && (
          <View style={groupStyles.stack}>
            <Field
              label="Search this group"
              value={query}
              onChangeText={setQuery}
              placeholder="Search bills, people, payments"
              autoCorrect={false}
              returnKeyType="search"
            />
            {visible.map((item) => {
              if (item.kind === 'settlement') {
                const { settlement } = item
                const undoable = canUndoSettlement(settlement, group, myId)
                return (
                  <Pressable
                    key={settlement.id}
                    disabled={!undoable}
                    onPress={() => undoPayment(settlement)}
                    accessibilityRole={undoable ? 'button' : undefined}
                    accessibilityHint={undoable ? 'Offers to undo this payment' : undefined}
                    style={[
                      groupStyles.listRow,
                      { borderColor: colors.rule, backgroundColor: colors.paperSunken },
                    ]}
                  >
                    <View style={groupStyles.grow}>
                      <Text variant="bodyStrong" numberOfLines={1}>
                        {settlementTitle(settlement, myId, ledger.nameOf)}
                      </Text>
                      <Text
                        variant="small"
                        tone={settlement.status === 'disputed' ? 'neg' : 'muted'}
                        numberOfLines={1}
                      >
                        {settlementStatusLabel(settlement.status)} · {settlement.method} ·{' '}
                        {item.at}
                      </Text>
                    </View>
                    <Text variant="mono" tone="muted">
                      {fmt(settlement.minor)}
                    </Text>
                  </Pressable>
                )
              }

              const { expense } = item
              const paidBy = expense.payers.map((p) => ledger.nameOf(p.personId)).join(', ')
              return (
                <Pressable
                  key={expense.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${expense.description}`}
                  onPress={() =>
                    router.push({
                      pathname: '/g/[groupId]/add',
                      params: { groupId, expenseId: expense.id },
                    })
                  }
                  style={({ pressed }) => [
                    groupStyles.listRow,
                    { borderColor: pressed ? colors.ink : colors.rule },
                  ]}
                >
                  <View style={groupStyles.grow}>
                    <Text variant="bodyStrong" numberOfLines={1}>
                      {expense.description}
                    </Text>
                    <Text variant="small" tone="muted" numberOfLines={1}>
                      {paidBy || 'nobody'} paid · {expense.category} · {expense.occurredOn}
                      {expense.original &&
                        ` · ${formatMoney(
                          money(BigInt(expense.original.minor), expense.original.currency),
                        )}`}
                    </Text>
                  </View>
                  <View style={groupStyles.end}>
                    <Text variant="mono">{fmt(expenseTotal(expense))}</Text>
                    <Text variant="label" tone="muted">
                      you {fmt(shareOf(expense, myId))}
                    </Text>
                  </View>
                </Pressable>
              )
            })}
            {visible.length === 0 && (
              <View style={[styles.empty, { borderColor: colors.rule }]}>
                <Text variant="small" tone="muted">
                  {activity.length === 0
                    ? 'Add the first bill.'
                    : `Nothing matches "${query.trim()}".`}
                </Text>
              </View>
            )}
          </View>
        )}

        {tab === 'charts' && (
          <GroupCharts expenses={expenses} members={members} currency={currency} />
        )}
      </ScrollView>

      <Sheet open={why !== null} onClose={() => setWhy(null)} title="Why this payment?">
        {explanation && (
          <View style={styles.why}>
            <Text variant="small" tone="muted">
              Simplifying a group means you may pay someone you never bought anything with.
              Here is what it replaced.
            </Text>
            <Text variant="small" tone="muted">
              {explanation.summary}
            </Text>
            <View style={groupStyles.stack}>
              <SectionLabel>This replaces</SectionLabel>
              {explanation.replaces.map((line, i) => (
                <View key={i} style={groupStyles.stack}>
                  <View style={styles.between}>
                    <Text variant="small">{line.label}</Text>
                    <Amount variant="mono" value={line.amount} />
                  </View>
                  <Rule />
                </View>
              ))}
              {explanation.replaces.length === 0 && (
                <Text variant="small" tone="muted">
                  Nothing directly owed.
                </Text>
              )}
            </View>
            {explanation.offsets.length > 0 && (
              <View style={groupStyles.stack}>
                <SectionLabel>Netted off along the way</SectionLabel>
                {explanation.offsets.map((line, i) => (
                  <View key={i} style={groupStyles.stack}>
                    <View style={styles.between}>
                      <Text variant="small">{line.label}</Text>
                      <Amount variant="mono" value={line.amount} />
                    </View>
                    <Rule />
                  </View>
                ))}
              </View>
            )}
            <Text variant="small" tone="muted">
              {explanation.closing}
            </Text>
          </View>
        )}
      </Sheet>

      <Sheet open={addingPerson} onClose={() => setAddingPerson(false)} title="Add someone">
        <View style={styles.why}>
          <Text variant="small" tone="muted">
            A name is enough. No email, no phone number, no invite to accept.
          </Text>
          <Field
            label="Their name"
            value={newName}
            maxLength={80}
            onChangeText={setNewName}
            placeholder="Aman"
            autoFocus
          />
          <Button
            label="Add to group"
            block
            disabled={!newName.trim()}
            onPress={() => {
              addPerson(newName, groupId)
              setNewName('')
              setAddingPerson(false)
            }}
          />
        </View>
      </Sheet>
    </Screen>
  )
}

const styles = StyleSheet.create({
  content: { padding: space.xl, gap: space.lg },
  notFound: { gap: space.md, paddingTop: space.xxl },
  beamCard: { paddingVertical: space.xl, gap: space.lg },
  focus: { borderRadius: 10, paddingHorizontal: space.lg, paddingVertical: space.md },
  settleRow: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: 10,
    padding: space.md,
    gap: space.md,
  },
  between: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: space.md,
  },
  panel: {
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderRadius: 10,
    padding: space.lg,
    gap: space.md,
  },
  shrink: { flexShrink: 1 },
  empty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: space.xxxl,
    alignItems: 'center',
  },
  why: { gap: space.lg },
})
