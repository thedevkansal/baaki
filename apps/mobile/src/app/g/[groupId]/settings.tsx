import * as Clipboard from 'expo-clipboard'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Share, StyleSheet, Switch, View } from 'react-native'
import {
  ConfirmRow,
  ScreenHeader,
  SectionLabel,
  Tag,
  groupStyles,
} from '@/components/group/bits'
import { Button, Card, Field, Screen, Text } from '@/components/ui'
import { api } from '@/lib/api'
import { calmError } from '@/lib/group/errors'
import { shareGroupCsv } from '@/lib/group/export-file'
import { useColors } from '@/theme/theme'
import { space } from '@/theme/tokens'
import { describeExport } from '@baaki/core/export'
import { deleteGroup, getState, markShared, updateGroup } from '@baaki/core/store/store'
import type { Group } from '@baaki/core/store/types'
import { useAppState, useGroupLedger } from '@baaki/core/store/use-store'
import { payloadFor, type JoinLink } from '@baaki/core/sync/payload'

/**
 * A group's settings: its name, simplify, currency, inviting people, export,
 * and leaving or deleting it.
 *
 * On the site the invite is its own sheet, because it is the thing somebody
 * goes looking for; here it is the first section of this screen, and the group
 * screen's "Invite" lands on it.
 */
export default function GroupSettings() {
  const { groupId } = useLocalSearchParams<{ groupId: string }>()
  const ledger = useGroupLedger(groupId)
  const group = ledger.group

  if (!group) {
    return (
      <Screen>
        <ScreenHeader title="Group settings" />
        <Text tone="muted">This group is not on this phone any more.</Text>
        <Button label="Back to your groups" onPress={() => router.replace('/')} />
      </Screen>
    )
  }
  return <Settings group={group} />
}

function Settings({ group }: { group: Group }) {
  const ledger = useGroupLedger(group.id)
  const { expenses, settlements, members, nameOf } = ledger
  const [name, setName] = useState(group.name)
  const [confirming, setConfirming] = useState<'local' | 'leave' | 'everyone' | null>(null)
  const [exportNote, setExportNote] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const colors = useColors()

  const renamed = name.trim() !== '' && name.trim() !== group.name
  const confirmedCount = settlements.filter((s) => s.status === 'confirmed').length

  /**
   * Back to the groups list, popping the group screen too: replacing only this
   * screen would leave "Group not found" one back-press away. `dismissTo` falls
   * back to a replace when the list is not in the stack.
   */
  const remove = (forEveryone: boolean) => {
    deleteGroup(group.id, { forEveryone })
    router.dismissTo('/')
  }

  const exportCsv = async () => {
    setExporting(true)
    setExportNote(null)
    try {
      const shared = await shareGroupCsv({
        groupName: group.name,
        currency: group.currency,
        members,
        expenses,
        settlements,
        nameOf,
      })
      if (!shared) setExportNote('This phone has nowhere to send a file to.')
    } catch {
      setExportNote('The file could not be made. Try again.')
    } finally {
      setExporting(false)
    }
  }

  return (
    <Screen>
      <ScreenHeader title="Group settings" />

      <Invite group={group} />

      <Card>
        <Field
          label="Group name"
          value={name}
          maxLength={80}
          onChangeText={setName}
          returnKeyType="done"
          onSubmitEditing={() => renamed && updateGroup(group.id, { name: name.trim() })}
        />
        <Button
          label={renamed ? 'Save name' : 'Saved'}
          kind="quiet"
          disabled={!renamed}
          onPress={() => updateGroup(group.id, { name: name.trim() })}
        />
      </Card>

      <Card>
        <View style={styles.toggleRow}>
          <View style={groupStyles.grow}>
            <SectionLabel>Simplify debts</SectionLabel>
            <Text variant="small" tone="muted">
              Collapse the group into the fewest payments. Every simplified debt still shows
              the original bills it stands for.
            </Text>
          </View>
          <Switch
            value={group.simplify}
            onValueChange={(simplify) => updateGroup(group.id, { simplify })}
            accessibilityLabel="Simplify debts"
            trackColor={{ false: colors.rule, true: colors.pos }}
            thumbColor={colors.paperRaised}
            ios_backgroundColor={colors.rule}
          />
        </View>
      </Card>

      <Card>
        <SectionLabel>Currency</SectionLabel>
        <Text variant="mono">{group.currency}</Text>
        <Text variant="small" tone="muted">
          {group.shared
            ? 'Fixed once a group is shared: everyone’s balances are carried in it.'
            : 'Every bill here is kept in this currency. Bills in another currency are converted as they are added.'}
        </Text>
      </Card>

      <Card>
        <SectionLabel>Export</SectionLabel>
        <Text variant="small" tone="muted">
          {expenses.length === 0
            ? 'Nothing to export yet.'
            : `A spreadsheet with a column per person: ${describeExport(expenses.length, confirmedCount)}.`}
        </Text>
        <Button
          label="Export CSV"
          kind="quiet"
          busy={exporting}
          disabled={expenses.length === 0}
          onPress={exportCsv}
        />
        {exportNote && (
          <Text variant="small" tone="neg">
            {exportNote}
          </Text>
        )}
      </Card>

      {group.shared ? (
        <>
          {/**
           * Two different acts, kept apart. Leaving tidies your own list and
           * touches nobody else; deleting for everyone takes the group off
           * every phone in it.
           */}
          <Card>
            <SectionLabel>Leave this group</SectionLabel>
            <Text variant="small" tone="muted">
              Takes it off this phone. Everyone else keeps it, and your bills stay in it so
              their balances still add up. The invite link brings you back.
            </Text>
            {confirming === 'leave' ? (
              <ConfirmRow
                label="Leave"
                onCancel={() => setConfirming(null)}
                onConfirm={() => remove(false)}
              />
            ) : (
              <Button
                label="Leave group"
                kind="quiet"
                onPress={() => setConfirming('leave')}
              />
            )}
          </Card>

          {group.owner && (
            <Card>
              <SectionLabel>Delete for everyone</SectionLabel>
              <Text variant="small" tone="muted">
                {`Removes ${expenses.length} ${expenses.length === 1 ? 'bill' : 'bills'} and every balance from every phone in this group, not only yours. This cannot be undone.`}
              </Text>
              {confirming === 'everyone' ? (
                <ConfirmRow
                  label="Delete for everyone"
                  onCancel={() => setConfirming(null)}
                  onConfirm={() => remove(true)}
                />
              ) : (
                <Button
                  label="Delete for everyone"
                  kind="quiet"
                  danger
                  onPress={() => setConfirming('everyone')}
                />
              )}
            </Card>
          )}
        </>
      ) : (
        <Card>
          <SectionLabel>Delete this group</SectionLabel>
          <Text variant="small" tone="muted">
            {expenses.length === 0
              ? 'Nothing has been added to it yet.'
              : `Removes ${expenses.length} ${expenses.length === 1 ? 'bill' : 'bills'} and every balance in it. This cannot be undone.`}
          </Text>
          {confirming === 'local' ? (
            <ConfirmRow
              label="Delete for good"
              onCancel={() => setConfirming(null)}
              onConfirm={() => remove(false)}
            />
          ) : (
            <Button
              label="Delete group"
              kind="quiet"
              danger
              onPress={() => setConfirming('local')}
            />
          )}
        </Card>
      )}
    </Screen>
  )
}

/**
 * Hand the group to the people in it, as the site's share sheet: a local group
 * is shared (pushed) to make its one link; a shared group's link is fetched as
 * the screen opens, read rather than pushed, so looking at it writes nothing.
 */
function Invite({ group }: { group: Group }) {
  const state = useAppState()
  // Who you are in this group, which in a joined group is not the device's own person.
  const myId = group.meId ?? state.meId
  const shared = Boolean(group.shared)
  const [invite, setInvite] = useState<string | null>(null)
  const [people, setPeople] = useState<JoinLink[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!shared || invite) return
    let live = true
    void (async () => {
      try {
        const result = await api.inviteLink(group.id)
        if (!live) return
        if (!result.ok || !result.inviteUrl) {
          setError(result.message ?? 'The link could not be fetched.')
          return
        }
        setError(null)
        setInvite(result.inviteUrl)
        setPeople(result.people ?? null)
      } catch (thrown) {
        if (live) setError(calmError(thrown))
      }
    })()
    return () => {
      live = false
    }
  }, [shared, invite, group.id, attempt])

  const share = async () => {
    setBusy(true)
    setError(null)
    try {
      const payload = payloadFor(getState(), group.id)
      if (!payload) {
        setError('That group could not be read.')
        return
      }
      const result = await api.shareGroup(payload, group.meId ?? getState().meId)
      if (!result.ok || !result.inviteUrl) {
        setError(result.message ?? 'The group could not be shared.')
        return
      }
      markShared(group.id)
      setInvite(result.inviteUrl)
      setPeople(result.people ?? null)
    } catch (thrown) {
      setError(calmError(thrown))
    } finally {
      setBusy(false)
    }
  }

  /**
   * The way to take back a link that went somewhere it should not have.
   * Admins only, because everybody still to join then needs the new one.
   */
  const reset = async () => {
    setResetting(true)
    setError(null)
    try {
      const result = await api.resetInviteLink(group.id)
      if (!result.ok || !result.inviteUrl) {
        setError(result.message ?? 'The link could not be changed.')
        return
      }
      setInvite(result.inviteUrl)
      setPeople(result.people ?? null)
      setCopied(false)
    } catch (thrown) {
      setError(calmError(thrown))
    } finally {
      setResetting(false)
    }
  }

  return (
    <Card>
      <SectionLabel>Invite to this group</SectionLabel>
      <Text variant="small" tone="muted">
        {shared
          ? 'Everyone here keeps their own copy, and balances stay in step across all of them.'
          : 'One link for everyone. Whoever opens it says who they are and gives their own UPI ID.'}
      </Text>

      {!shared && (
        <Button
          label={busy ? 'Making the link…' : 'Create an invite link'}
          block
          busy={busy}
          onPress={share}
        />
      )}

      {shared && !invite && !error && (
        <Text variant="small" tone="muted">
          Fetching the link…
        </Text>
      )}

      {error && (
        <>
          <Text variant="small" tone="neg">
            {error}
          </Text>
          {shared && !invite && (
            <Button
              label="Try again"
              kind="quiet"
              onPress={() => setAttempt((n) => n + 1)}
            />
          )}
        </>
      )}

      {invite && (
        <View style={groupStyles.stack}>
          <Text variant="mono" selectable>
            {invite}
          </Text>
          <View style={groupStyles.row}>
            <View style={groupStyles.grow}>
              <Button
                label="Share link"
                block
                onPress={() =>
                  void Share.share({
                    message: `Join "${group.name}" on Baaki: ${invite}`,
                  }).catch(() => {})
                }
              />
            </View>
            <Button
              label={copied ? 'Copied' : 'Copy'}
              kind="quiet"
              onPress={() =>
                void Clipboard.setStringAsync(invite)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }
            />
          </View>
          <Text variant="small" tone="muted">
            Send it to everyone. Each person says who they are and gives their own UPI ID,
            so neither is yours to get wrong.
          </Text>
          {shared && group.owner && (
            <Button
              label={
                resetting
                  ? 'Making a new link…'
                  : 'Stop this link working and make a new one'
              }
              kind="bare"
              danger
              busy={resetting}
              onPress={reset}
            />
          )}
        </View>
      )}

      {people && people.length > 0 && (
        <View style={groupStyles.stack}>
          <SectionLabel>Who is here</SectionLabel>
          {people.map((person) => (
            <View key={person.personId} style={styles.personRow}>
              <View style={[groupStyles.grow, groupStyles.row]}>
                <Text variant="small" numberOfLines={1} style={styles.shrink}>
                  {person.name}
                </Text>
                {person.personId === myId && <Tag label="you" />}
              </View>
              <Text variant="label" tone={person.claimed ? 'pos' : 'muted'}>
                {person.claimed ? 'joined' : 'not yet'}
              </Text>
            </View>
          ))}
        </View>
      )}

      {invite && (
        <Text variant="small" tone="muted">
          Anyone with this link can join, so send it to the group and not to a public place.
          Somebody already in keeps their seat: the link cannot be used to take a name that
          is taken.
        </Text>
      )}
    </Card>
  )
}

const styles = StyleSheet.create({
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.xs,
  },
  shrink: { flexShrink: 1 },
})
