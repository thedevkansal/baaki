import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
  Avatar,
  ScreenHeader,
  SectionLabel,
  Tag,
  goBack,
  groupStyles,
} from '@/components/group/bits'
import { Amount, Button, Card, Field, Screen, Text } from '@/components/ui'
import { api, sync } from '@/lib/api'
import { expenseTotal, shareOf } from '@/lib/group/activity'
import { calmError } from '@/lib/group/errors'
import { personPermissions, personSummary, vpaProvenance } from '@/lib/group/person'
import { useColors } from '@/theme/theme'
import { space } from '@/theme/tokens'
import { formatMoney } from '@baaki/core/format'
import { money, zero } from '@baaki/core/money'
import { removePersonFromGroup, renamePerson, setPersonVpa } from '@baaki/core/store/store'
import type { Group, Person } from '@baaki/core/store/types'
import { useGroupLedger } from '@baaki/core/store/use-store'
import { isValidVpa } from '@baaki/core/upi/link'

/**
 * One person in a group, and only what you have in common with them: what sits
 * between you two, what they put in and used, the bills they are on. Then what
 * this device may do about them, which depends on whose name it is (see
 * `personPermissions`): rename, their UPI ID, make admin, ask for a UPI ID,
 * remove.
 */
export default function PersonScreen() {
  const { groupId, personId } = useLocalSearchParams<{
    groupId: string
    personId: string
  }>()
  const ledger = useGroupLedger(groupId)
  const { group, myId } = ledger
  const person = ledger.personOf(personId)

  if (!group || !person || !group.memberIds.includes(person.id)) {
    return (
      <Screen>
        <ScreenHeader title="" />
        <View style={styles.missing}>
          <Text variant="title">Not in this group</Text>
          <Text tone="muted">They may have been removed, or the group is gone.</Text>
          <Button label="Back" kind="quiet" onPress={goBack} />
        </View>
      </Screen>
    )
  }

  // Keyed by person, so the form starts again from their stored values when the
  // screen is reused for somebody else.
  return (
    <PersonView
      key={person.id}
      group={group}
      person={person}
      groupId={groupId}
      myId={myId}
    />
  )
}

function PersonView({
  group,
  person,
  groupId,
  myId,
}: {
  group: Group
  person: Person
  groupId: string
  myId: string
}) {
  const ledger = useGroupLedger(groupId)
  const colors = useColors()
  const currency = group.currency
  const fmt = (minor: bigint) => formatMoney(money(minor, currency))

  const can = personPermissions(person, group, myId)
  const summary = personSummary(person.id, ledger.expenses, ledger.settlements)
  const net = ledger.balances.find((b) => b.person.id === person.id)?.net ?? zero(currency)
  const between = ledger.yourSplit.find((p) => p.person.id === person.id)?.amount
  const youOwe = between !== undefined && between.minor < 0n
  const owesYou = between !== undefined && between.minor > 0n
  const provenance = vpaProvenance(person, group, myId)

  const [name, setName] = useState(person.name)
  const [vpa, setVpa] = useState(person.vpa ?? '')
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [promoting, setPromoting] = useState(false)
  const [promoted, setPromoted] = useState(false)
  const [asking, setAsking] = useState(false)
  const [asked, setAsked] = useState(false)

  const vpaLooksWrong = vpa.trim() !== '' && !isValidVpa(vpa.trim())
  const dirty =
    name.trim() !== person.name || (can.canEditVpa && vpa.trim() !== (person.vpa ?? ''))

  /**
   * One Save for both fields. The site's UPI field once wrote on every
   * keystroke, which sent a push per character.
   */
  const save = () => {
    if (name.trim() !== person.name) renamePerson(person.id, name)
    if (can.canEditVpa && vpa.trim() !== (person.vpa ?? '')) setPersonVpa(person.id, vpa)
    setSaved(true)
  }

  /**
   * The server is the one that knows who is admin, so the new role arrives on
   * the next pull rather than being written here; a pull is asked for straight
   * away so the screen shows it.
   */
  const makeAdmin = async () => {
    setPromoting(true)
    setError(null)
    try {
      const result = await api.makeAdmin(groupId, person.id)
      if (!result.ok) {
        setError(result.message ?? 'They could not be made an admin.')
        return
      }
      setPromoted(true)
      await sync.pull(groupId).catch(() => {})
    } catch (thrown) {
      setError(calmError(thrown))
    } finally {
      setPromoting(false)
    }
  }

  /** The ask reaches them inside Baaki, rather than you chasing them elsewhere. */
  const nudge = async () => {
    setAsking(true)
    setError(null)
    try {
      const result = await api.sendNudge(groupId, person.id)
      if (result.ok) setAsked(true)
      else setError(result.message ?? 'The ask could not be sent.')
    } catch (thrown) {
      setError(calmError(thrown))
    } finally {
      setAsking(false)
    }
  }

  const remove = () => {
    const result = removePersonFromGroup(groupId, person.id)
    if (result.removed) goBack()
    else setError(result.reason ?? 'They could not be removed.')
  }

  return (
    <Screen
      footer={
        youOwe ? (
          <Button
            label={`Settle ${fmt(-between.minor)} with ${person.name}`}
            block
            onPress={() =>
              router.push({
                pathname: '/g/[groupId]/settle',
                params: { groupId, with: person.id },
              })
            }
          />
        ) : undefined
      }
    >
      <ScreenHeader title={can.isMe ? 'You' : person.name} />

      <Card style={styles.hero}>
        <Avatar name={person.name} size={44} />
        <View style={groupStyles.grow}>
          <SectionLabel>Across this group</SectionLabel>
          <Amount variant="title" value={net} signedTone />
        </View>
        <View style={styles.tags}>
          {can.isAdmin && group.shared && <Tag label="admin" />}
          {group.shared && !can.isMe && (
            <Tag
              label={can.joined ? 'joined' : 'not yet'}
              tone={can.joined ? 'pos' : 'muted'}
            />
          )}
        </View>
      </Card>

      {!can.isMe && between !== undefined && (
        <View style={[styles.between, { backgroundColor: colors.paperSunken }]}>
          <Text variant="small">
            <Text variant="small" tone="muted">
              Between you two:{' '}
            </Text>
            {youOwe ? `you owe ${person.name} ` : owesYou ? `${person.name} owes you ` : ''}
            <Text variant="mono" tone={youOwe ? 'neg' : 'pos'}>
              {fmt(between.minor < 0n ? -between.minor : between.minor)}
            </Text>
          </Text>
        </View>
      )}
      {!can.isMe && between === undefined && (
        <View style={[styles.between, { backgroundColor: colors.paperSunken }]}>
          <Text variant="small">
            <Text variant="small" tone="muted">
              Between you two:{' '}
            </Text>
            nothing outstanding.
          </Text>
        </View>
      )}

      <View style={groupStyles.row}>
        <Card style={groupStyles.grow}>
          <SectionLabel>Put in</SectionLabel>
          <Text variant="mono">{fmt(summary.putIn)}</Text>
        </Card>
        <Card style={groupStyles.grow}>
          <SectionLabel>Used</SectionLabel>
          <Text variant="mono">{fmt(summary.used)}</Text>
        </Card>
      </View>

      <View style={groupStyles.stack}>
        <SectionLabel>
          {summary.bills.length} {summary.bills.length === 1 ? 'bill' : 'bills'}
        </SectionLabel>
        {summary.bills.map((expense) => {
          const paidThis = expense.payers.some((p) => p.personId === person.id)
          return (
            <View
              key={expense.id}
              style={[groupStyles.listRow, { borderColor: colors.rule }]}
            >
              <View style={groupStyles.grow}>
                <Text variant="small" numberOfLines={1}>
                  {expense.description}
                </Text>
                <Text variant="small" tone="muted" numberOfLines={1}>
                  {paidThis
                    ? `${can.isMe ? 'You' : person.name} paid`
                    : `${expense.payers.map((p) => ledger.nameOf(p.personId)).join(', ')} paid`}{' '}
                  · {expense.occurredOn}
                </Text>
              </View>
              <View style={groupStyles.end}>
                <Text variant="mono">{fmt(expenseTotal(expense))}</Text>
                <Text variant="label" tone="muted">
                  {can.isMe ? 'you' : 'their share'} {fmt(shareOf(expense, person.id))}
                </Text>
              </View>
            </View>
          )
        })}
        {summary.bills.length === 0 && (
          <View style={[styles.empty, { borderColor: colors.rule }]}>
            <Text variant="small" tone="muted">
              Nothing shared yet.
            </Text>
          </View>
        )}
      </View>

      {(can.canRename || can.canEditVpa) && (
        <Card>
          <SectionLabel>{can.isMe ? 'You' : 'Name'}</SectionLabel>
          <Field
            label="Name"
            value={name}
            maxLength={80}
            onChangeText={(text) => {
              setName(text)
              setSaved(false)
            }}
            placeholder="Name"
          />
          {can.canEditVpa && (
            <Field
              label="Your UPI ID"
              mono
              value={vpa}
              onChangeText={(text) => {
                setVpa(text)
                setSaved(false)
              }}
              placeholder="rahul@okhdfcbank"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              error={
                vpaLooksWrong
                  ? 'That does not look like a UPI ID. Example: rahul@okhdfcbank'
                  : undefined
              }
            />
          )}
          <Button
            label={dirty ? 'Save' : saved ? 'Saved' : 'Save'}
            kind="quiet"
            disabled={!dirty || !name.trim() || vpaLooksWrong}
            onPress={save}
          />
          {!can.isMe && can.canRename && (
            <Text variant="small" tone="muted">
              A placeholder until they open the invite. Once they do, their name and UPI ID
              are theirs to set.
            </Text>
          )}
        </Card>
      )}

      {!can.isMe && (
        <Card>
          <SectionLabel>UPI ID</SectionLabel>
          {person.vpa ? (
            <>
              <Text variant="mono">{person.vpa}</Text>
              {provenance === 'theirs' && (
                <Text variant="small" tone="muted">
                  {person.name} set this themselves. Nobody else can.
                </Text>
              )}
              {provenance === 'typed-by-someone' && (
                <Text variant="small" tone="neg">
                  {person.name} has not joined, so somebody else typed this. Check it with
                  them before you pay.
                </Text>
              )}
            </>
          ) : (
            <Text variant="small">
              {can.joined
                ? `${person.name} has no UPI ID on their account.`
                : group.shared
                  ? `${person.name} has not joined yet, so there is no UPI ID to pay.`
                  : `No UPI ID for ${person.name} yet.`}
            </Text>
          )}
          <Text variant="small" tone="muted">
            {group.shared
              ? 'Only they can set it. Typing it for them is how money reaches the wrong person.'
              : 'Only they can change their name and UPI ID once they join.'}
          </Text>
          {can.canNudge && (
            <Button
              label={asked ? `${person.name} has been asked` : `Ask ${person.name} for it`}
              kind="quiet"
              busy={asking}
              disabled={asked}
              onPress={nudge}
            />
          )}
          {can.shouldInvite && (
            <Button
              label={`Send ${person.name} the group`}
              onPress={() =>
                router.push({ pathname: '/g/[groupId]/settings', params: { groupId } })
              }
            />
          )}
        </Card>
      )}

      {can.canRemove && (
        <Card>
          <SectionLabel>{can.canMakeAdmin ? 'Admin and removal' : 'Remove'}</SectionLabel>
          {can.canMakeAdmin && (
            <>
              <Text variant="small" tone="muted">
                An admin can invite, remove people and fix names nobody has claimed. Nobody
                can be demoted, so a group is never left without one.
              </Text>
              <Button
                label={
                  promoted
                    ? `${person.name} is an admin now`
                    : promoting
                      ? 'Making them an admin…'
                      : `Make ${person.name} an admin`
                }
                kind="quiet"
                busy={promoting}
                disabled={promoted}
                onPress={makeAdmin}
              />
            </>
          )}
          {/**
           * A button that cannot do anything reads as broken rather than as
           * refused, so when somebody is on a bill the bill is what is named.
           */}
          {summary.onSomething ? (
            <Text variant="small" tone="muted">
              {person.name} is on {summary.bills.length}{' '}
              {summary.bills.length === 1 ? 'bill' : 'bills'} here, so they cannot be taken
              out: their share would be owed by nobody. Take them off those bills first, or
              delete the bills.
            </Text>
          ) : (
            <>
              <Text variant="small" tone="muted">
                They are not on anything yet, so they can be taken out cleanly.
              </Text>
              <Button label="Remove from group" danger kind="quiet" onPress={remove} />
            </>
          )}
        </Card>
      )}

      {error && (
        <Text variant="small" tone="neg">
          {error}
        </Text>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  missing: { gap: space.md, paddingTop: space.xxl },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.lg,
    paddingVertical: space.xl,
  },
  tags: { gap: space.xs, alignItems: 'flex-end' },
  between: { borderRadius: 10, paddingHorizontal: space.lg, paddingVertical: space.md },
  empty: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 10,
    paddingVertical: space.xl,
    alignItems: 'center',
  },
})
