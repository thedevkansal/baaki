import * as Clipboard from 'expo-clipboard'
import * as Haptics from 'expo-haptics'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, Linking, Share, StyleSheet, View } from 'react-native'
import { formatMoney } from '@baaki/core/format'
import { money, toMajorString, type Money } from '@baaki/core/money'
import {
  deleteSettlement,
  proposeSettlement,
  setPersonVpa,
  setSettlementStatus,
} from '@baaki/core/store/store'
import type { Group, Person, Settlement } from '@baaki/core/store/types'
import { personIdOf, useGroupLedger, type GroupLedger } from '@baaki/core/store/use-store'
import { isValidVpa } from '@baaki/core/upi/link'
import { Button, Card, Field, Screen, Text } from '@/components/ui'
import { Grow, Header, Row, Section, Start } from '@/components/settle/bits'
import { QrCode } from '@/components/settle/qr-code'
import { api, sync } from '@/lib/api'
import {
  canUndo,
  leftToPay,
  methodFor,
  owedTo,
  parseAmount,
  payeeVpa,
  settlementsAtHand,
} from '@/lib/settle/rules'
import { upiPayLink } from '@/lib/settle/upi'
import { space } from '@/theme/tokens'

/**
 * What to say when a request to the server got no answer at all: offline, or
 * a server without `/api/v1` yet. Nothing was recorded, so it is safe to try
 * again.
 */
const UNREACHABLE =
  'Baaki could not reach its server, so nothing was sent. Check your connection and try again.'

/**
 * Settle up (`?with=<personId>`).
 *
 * The site's settle sheet and the payment rows of its group page, as one
 * screen: what you owe somebody, a UPI payment with everything filled in, a QR
 * when no UPI app on this phone will take it, cash, and the two-sided record
 * that follows. Baaki cannot see the payment itself, so "I paid" records a
 * claim, and only the person paid can confirm it. Without `with`, it lists who
 * you pay and every payment waiting on you.
 */
export default function Settle() {
  const params = useLocalSearchParams<{ groupId: string; with?: string }>()
  const groupId = String(params.groupId)
  const ledger = useGroupLedger(groupId)
  const { group } = ledger

  if (!group) {
    return (
      <Screen>
        <Header title="Group not found" />
        <Text tone="muted">It may have been deleted, or stored on another device.</Text>
        <Start>
          <Button
            kind="quiet"
            label="Back to your groups"
            onPress={() => router.replace('/')}
          />
        </Start>
      </Screen>
    )
  }

  const withId = typeof params.with === 'string' ? params.with : undefined
  const to = withId && withId !== ledger.myId ? ledger.personOf(withId) : undefined
  // Remounted per person, so a typed amount never carries over to somebody else.
  return <SettleScreen key={to?.id ?? ''} group={group} ledger={ledger} to={to} />
}

function SettleScreen({
  group,
  ledger,
  to,
}: {
  group: Group
  ledger: GroupLedger
  to: Person | undefined
}) {
  const { myId, me, nameOf } = ledger
  const groupId = group.id
  const shared = Boolean(group.shared)
  const currency = group.currency
  const admin = group.owner === true || (group.admins ?? []).includes(myId)
  const at = settlementsAtHand(ledger.settlements, myId, to?.id)
  const amountOf = (s: Settlement) => money(BigInt(s.minor), currency)

  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  /**
   * Answer a payment: confirm it, turn it down, or (for your own turned-down
   * one) ask again.
   *
   * On a shared group the server decides, because it is the only party that
   * can tell who is asking. The local write happens only once it has said yes,
   * so a refused answer never shows as an accepted one, and a pull then brings
   * this copy in line with everybody else's.
   */
  const answer = async (id: string, verdict: 'confirmed' | 'disputed' | 'proposed') => {
    setProblem(null)
    if (shared) {
      setBusy(id)
      try {
        const result =
          verdict === 'proposed'
            ? await api.reproposeSettlement(groupId, id)
            : await api.answerSettlement(groupId, id, verdict)
        if (!result.ok) {
          setProblem(result.message ?? 'That could not be recorded.')
          return
        }
      } catch {
        setProblem(UNREACHABLE)
        return
      } finally {
        setBusy(null)
      }
    }
    setSettlementStatus(id, verdict)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
    if (shared) void sync.pull(groupId).catch(() => {})
  }

  /** Undo a payment that already moved a balance, after saying what that does. */
  const undoSettled = (s: Settlement) => {
    Alert.alert(
      'Undo this payment?',
      `The ${formatMoney(amountOf(s))} goes back to being owed, for both of you.`,
      [
        { text: 'Keep it', style: 'cancel' },
        { text: 'Undo', style: 'destructive', onPress: () => deleteSettlement(s.id) },
      ],
    )
  }

  const owed = to
    ? owedTo({
        transfers: ledger.transfers,
        yourSplit: ledger.yourSplit,
        myId,
        withId: to.id,
      })
    : null
  const left = owed ? leftToPay(owed, at.yourProposals) : null
  const paying = Boolean(to && me && left && left.minor > 0n)

  const pay = usePayForm({
    group,
    myId,
    to,
    left: left ?? money(0n, currency),
  })

  const answers = (
    <>
      {problem ? (
        <Text variant="small" tone="neg">
          {problem}
        </Text>
      ) : null}

      {at.waitingForYou.length > 0 && (
        <Section label="Waiting for you">
          {at.waitingForYou.map((s) => (
            <Card key={s.id}>
              <Text>
                {nameOf(s.fromId)} says they paid you {formatMoney(amountOf(s))}.
              </Text>
              {/**
               * Confirming is the payee's alone: it is the act that moves a
               * balance, and the server refuses it from anybody else even if
               * the request is forged.
               */}
              <Row>
                <Grow>
                  <Button
                    kind="quiet"
                    block
                    label="Not received"
                    disabled={busy !== null}
                    onPress={() => void answer(s.id, 'disputed')}
                  />
                </Grow>
                <Grow>
                  <Button
                    block
                    label="Confirm"
                    busy={busy === s.id}
                    disabled={busy !== null}
                    onPress={() => void answer(s.id, 'confirmed')}
                  />
                </Grow>
              </Row>
            </Card>
          ))}
        </Section>
      )}

      {at.turnedDown.length > 0 && (
        <Section label="Not received">
          {at.turnedDown.map((s) => (
            <Card key={s.id}>
              {/**
               * "Not received" has to come back to the person who said they
               * paid, or it is a dead end: the balance never moved, and the
               * only person who can do anything about it never finds out.
               */}
              <Text>
                {nameOf(s.toId)} says the {formatMoney(amountOf(s))} has not arrived.
                Nothing moved.
              </Text>
              <Row>
                <Grow>
                  <Button
                    kind="quiet"
                    block
                    label="Clear it"
                    disabled={busy !== null}
                    onPress={() => deleteSettlement(s.id)}
                  />
                </Grow>
                <Grow>
                  <Button
                    block
                    label="Ask again"
                    busy={busy === s.id}
                    disabled={busy !== null}
                    onPress={() => void answer(s.id, 'proposed')}
                  />
                </Grow>
              </Row>
            </Card>
          ))}
        </Section>
      )}

      {at.yourProposals.length > 0 && (
        <Section label="Waiting for them">
          {at.yourProposals.map((s) => (
            <Card key={s.id}>
              <Text>
                You paid {nameOf(s.toId)} {formatMoney(amountOf(s))}. Waiting for them to
                confirm.
              </Text>
              <Row>
                <Grow>
                  <Button
                    kind="quiet"
                    block
                    label="Undo"
                    onPress={() => deleteSettlement(s.id)}
                  />
                </Grow>
                {/**
                 * A group only on this device has no other phone to confirm
                 * on, so this one records what it was told, as the site does
                 * for payments between two other people.
                 */}
                {!shared && (
                  <Grow>
                    <Button
                      block
                      label={`${nameOf(s.toId)} got it`}
                      onPress={() => void answer(s.id, 'confirmed')}
                    />
                  </Grow>
                )}
              </Row>
            </Card>
          ))}
          <Text variant="small" tone="muted">
            {shared
              ? 'Nothing moves until they confirm it on their own phone.'
              : 'This group is only on this device, so a payment moves when you record that it arrived. Share the group and each person answers for themselves.'}
          </Text>
        </Section>
      )}
    </>
  )

  if (!to) {
    const yours = ledger.transfers
      .filter((t) => personIdOf(t.from) === myId)
      .map((t) => ({ person: ledger.personOf(personIdOf(t.to)), amount: t.amount }))
      .filter((t): t is { person: Person; amount: Money } => Boolean(t.person))
    const nothing =
      yours.length === 0 &&
      at.waitingForYou.length === 0 &&
      at.turnedDown.length === 0 &&
      at.yourProposals.length === 0
    return (
      <Screen>
        <Header kicker={group.name} title="Settle up" />
        {answers}
        {yours.length > 0 && (
          <Section label="You pay">
            {yours.map(({ person, amount }) => (
              <Card key={person.id}>
                <View style={styles.between}>
                  <Text style={styles.shrink} numberOfLines={1}>
                    Settle with {person.name}
                  </Text>
                  <Text tabular tone="neg">
                    {formatMoney(amount)}
                  </Text>
                </View>
                <Button
                  label="Settle up"
                  onPress={() => router.setParams({ with: person.id })}
                />
              </Card>
            ))}
          </Section>
        )}
        {nothing && <Text tone="muted">You are square with everyone here.</Text>}
      </Screen>
    )
  }

  const theyOwe = ledger.yourSplit.find((s) => s.person.id === to.id && s.amount.minor > 0n)

  return (
    <Screen footer={paying ? pay.footer : undefined}>
      <Header kicker={group.name} title={paying ? `Pay ${to.name}` : to.name} />

      {paying ? (
        <>
          <Text variant="small" tone="muted">
            Baaki cannot see the payment itself, so this records that you paid and asks{' '}
            {to.name} to confirm.
          </Text>
          <Card style={styles.hero}>
            <Text variant="small" tone="muted">
              You owe {to.name}
            </Text>
            <Text tabular tone="neg" variant="hero">
              {formatMoney(left!)}
            </Text>
          </Card>
          {pay.body}
        </>
      ) : owed ? (
        <Card>
          <Text>
            You have recorded paying {to.name}{' '}
            {formatMoney(
              money(
                at.yourProposals.reduce((total, s) => total + BigInt(s.minor), 0n),
                currency,
              ),
            )}
            . Nothing moves until {to.name} confirms.
          </Text>
        </Card>
      ) : theyOwe ? (
        <Card>
          <Text>
            {to.name} owes you{' '}
            <Text tabular tone="pos">
              {formatMoney(theyOwe.amount)}
            </Text>
            .
          </Text>
          <Text variant="small" tone="muted">
            When they pay, it shows here for you to confirm.
          </Text>
        </Card>
      ) : (
        <Text tone="muted">You and {to.name} are square.</Text>
      )}

      {answers}

      {at.settled.length > 0 && (
        <Section label="Settled">
          {at.settled.slice(0, 5).map((s) => (
            <View key={s.id} style={styles.between}>
              <View style={styles.shrink}>
                <Text variant="small" numberOfLines={1}>
                  {s.fromId === myId ? `You paid ${to.name}` : `${to.name} paid you`}
                </Text>
                <Text variant="small" tone="muted">
                  {s.method} · {s.createdAt.slice(0, 10)}
                </Text>
              </View>
              <Text tabular tone="muted" variant="small">
                {formatMoney(amountOf(s))}
              </Text>
              {canUndo(s, { shared, myId, admin }) && (
                <Button kind="bare" label="Undo" onPress={() => undoSettled(s)} />
              )}
            </View>
          ))}
        </Section>
      )}
    </Screen>
  )
}

/**
 * The paying half of the screen: amount, the payee's UPI ID, the UPI intent
 * with its QR and copy fallbacks, and the footer that records the payment.
 *
 * A hook rather than a component because its footer belongs in the screen's
 * pinned footer while the rest scrolls.
 */
function usePayForm({
  group,
  myId,
  to,
  left,
}: {
  group: Group
  /** Who this device is in this group: the payer. */
  myId: string
  to: Person | undefined
  left: Money
}) {
  const currency = group.currency
  const shared = Boolean(group.shared)
  const joined = Boolean(to && (group.claimed ?? []).includes(to.id))

  // Follows what is left to pay until it is edited, so recording part of a
  // debt offers the rest without a stale number in the field.
  const [typedAmount, setTypedAmount] = useState<string | null>(null)
  const amountText = typedAmount ?? toMajorString(left)
  const parsed = parseAmount(amountText, currency)
  const amount = parsed.ok ? parsed.amount : null

  const vpaState = payeeVpa({ shared, joined, vpa: to?.vpa })
  const [typedVpa, setTypedVpa] = useState(to?.vpa ?? '')
  const vpa =
    vpaState.kind === 'typable'
      ? typedVpa.trim()
      : vpaState.kind === 'own' || vpaState.kind === 'unverified'
        ? vpaState.vpa
        : ''

  const link =
    to && amount
      ? upiPayLink({ vpa, payeeName: to.name, amount, groupName: group.name })
      : null

  const [showQr, setShowQr] = useState(false)
  const [noApp, setNoApp] = useState(false)
  const [copied, setCopied] = useState(false)
  const [asked, setAsked] = useState(false)
  const [asking, setAsking] = useState(false)
  const [askProblem, setAskProblem] = useState<string | null>(null)

  /**
   * Hand the payment to whichever UPI app the phone picks.
   *
   * Android 11 hides other apps from `canOpenURL` unless the manifest declares
   * the scheme, so a "no" from it is not trusted: the link is simply opened,
   * and only a failure to open it means there is no UPI app. Then the same
   * payload is offered as a QR, to scan from another phone.
   */
  const openUpi = async () => {
    if (!link) return
    try {
      await Linking.openURL(link)
    } catch {
      setNoApp(true)
      setShowQr(true)
    }
  }

  /** Ask them, inside Baaki, to add their own UPI ID. */
  const ask = async () => {
    if (!to) return
    setAsking(true)
    setAskProblem(null)
    try {
      const result = await api.sendNudge(group.id, to.id)
      if (result.ok) setAsked(true)
      else setAskProblem(result.message ?? 'They could not be asked just now.')
    } catch {
      setAskProblem(UNREACHABLE)
    } finally {
      setAsking(false)
    }
  }

  /** Send them the group: they give their own name and UPI ID as they join. */
  const invite = async () => {
    setAsking(true)
    setAskProblem(null)
    try {
      const result = await api.inviteLink(group.id)
      if (!result.ok || !result.inviteUrl) {
        setAskProblem(result.message ?? 'The link could not be fetched.')
        return
      }
      await Share.share({ message: `Join ${group.name} on Baaki: ${result.inviteUrl}` })
    } catch {
      setAskProblem(UNREACHABLE)
    } finally {
      setAsking(false)
    }
  }

  const record = (method: Settlement['method']) => {
    if (!to || !amount) return
    if (vpaState.kind === 'typable' && isValidVpa(typedVpa) && typedVpa.trim() !== to.vpa) {
      setPersonVpa(to.id, typedVpa.trim())
    }
    proposeSettlement({
      groupId: group.id,
      fromId: myId,
      toId: to.id,
      minor: amount.minor,
      method,
    })
    setTypedAmount(null)
    setShowQr(false)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {})
  }

  if (!to) return { body: null, footer: null }

  const amountError = parsed.ok ? undefined : parsed.message
  const over = amount && amount.minor > left.minor

  const body = (
    <>
      <Field
        label="Amount"
        mono
        value={amountText}
        onChangeText={setTypedAmount}
        keyboardType="decimal-pad"
        error={amountError}
        accessibilityHint={`In ${currency}`}
      />
      {over ? (
        <Text variant="small" tone="muted">
          That is more than you owe {to.name}. The extra becomes something they owe you.
        </Text>
      ) : null}

      {vpaState.kind === 'typable' && (
        <>
          <Field
            label={`${to.name}'s UPI ID`}
            mono
            value={typedVpa}
            onChangeText={setTypedVpa}
            placeholder="priya@okhdfcbank"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            error={
              typedVpa.trim() !== '' && !isValidVpa(typedVpa)
                ? 'That is not a valid UPI ID.'
                : undefined
            }
          />
          <Text variant="small" tone="muted">
            This group is only on this device, so you are keeping their details. Once they
            join, it is theirs to set.
          </Text>
        </>
      )}

      {(vpaState.kind === 'own' || vpaState.kind === 'unverified') && (
        <Card>
          <Text variant="label" tone="muted">
            Paying
          </Text>
          <Text variant="mono" selectable>
            {vpaState.vpa}
          </Text>
          {/**
           * Only true once they have joined. A UPI ID on somebody who has not
           * was typed by whoever set the group up, and saying otherwise is the
           * one claim here that sends money astray.
           */}
          <Text variant="small" tone={vpaState.kind === 'own' ? 'muted' : 'neg'}>
            {vpaState.kind === 'own'
              ? `${to.name} set this themselves. Nobody else can.`
              : `${to.name} has not joined, so somebody else typed this. Check it with them before you pay.`}
          </Text>
        </Card>
      )}

      {(vpaState.kind === 'ask' || vpaState.kind === 'invite') && (
        <Card>
          {/**
           * A UPI ID is required to join, so somebody without one has almost
           * always not joined: a name somebody typed, with no device to be
           * asked anything. Sending them the group collects it on the way in.
           * The ask is for the case that is left: somebody who joined and then
           * cleared theirs.
           */}
          <Text>
            {vpaState.kind === 'ask'
              ? `${to.name} has no UPI ID on their account.`
              : `${to.name} has not joined yet, so there is no UPI ID to pay.`}
          </Text>
          <Text variant="small" tone="muted">
            {vpaState.kind === 'ask'
              ? 'Only they can add it. Typing it for them is how money reaches the wrong person, and Baaki cannot see the payment to catch it.'
              : 'Send them the group. They put in their own name and UPI ID as they join, which is the only way either is right.'}
          </Text>
          <Start>
            {vpaState.kind === 'ask' ? (
              <Button
                kind="quiet"
                label={asked ? `${to.name} has been asked` : `Ask ${to.name} for it`}
                disabled={asked}
                busy={asking}
                onPress={() => void ask()}
              />
            ) : (
              <Button
                label={`Send ${to.name} the group`}
                busy={asking}
                onPress={() => void invite()}
              />
            )}
          </Start>
          {askProblem ? (
            <Text variant="small" tone="neg">
              {askProblem}
            </Text>
          ) : null}
        </Card>
      )}

      {currency !== 'INR' && (
        <Text variant="small" tone="muted">
          UPI settles in rupees only, so record this one as cash or a bank transfer.
        </Text>
      )}

      {link && (
        <Section label={showQr ? 'Scan to pay' : 'Open your UPI app'}>
          {showQr ? (
            <Card style={styles.qr}>
              <QrCode
                value={link}
                size={208}
                label={`UPI QR to pay ${to.name} ${amount ? formatMoney(amount) : ''}`}
              />
              <Text variant="small" tone="muted" style={styles.centre}>
                {noApp
                  ? `No UPI app on this phone would open it. Scan this from another phone: ${to.name}, the amount and the note are already in it.`
                  : `Scan it from any other phone. ${to.name}, the amount and the note are already in it.`}
              </Text>
              <Text variant="mono" selectable style={styles.centre}>
                {vpa}
              </Text>
            </Card>
          ) : (
            <Button
              label={`Pay ${amount ? formatMoney(amount) : ''} with UPI`}
              onPress={() => void openUpi()}
            />
          )}
          {/**
           * A QR is not a consolation prize. It is how you pay from a second
           * phone, or hand the screen to somebody standing next to you, and it
           * carries the same prefilled payload as the intent.
           */}
          <View style={styles.links}>
            <Button
              kind="bare"
              label={showQr ? 'Open a UPI app instead' : 'Show a QR to scan instead'}
              onPress={() => setShowQr((current) => !current)}
            />
            <Button
              kind="bare"
              label={copied ? 'UPI ID copied' : 'Copy the UPI ID instead'}
              onPress={() => {
                void Clipboard.setStringAsync(vpa)
                  .then(() => setCopied(true))
                  .catch(() => {})
              }}
            />
          </View>
        </Section>
      )}

      <Start>
        <Button
          kind="bare"
          label="Paid by bank transfer"
          disabled={!amount}
          onPress={() => record('bank')}
        />
      </Start>

      <Text variant="small" tone="muted">
        Nothing moves until {to.name} confirms. Until then it shows as pending for both of
        you.
      </Text>
    </>
  )

  const footer = (
    <Row>
      <Grow>
        <Button
          kind="quiet"
          block
          label="Paid in cash"
          disabled={!amount}
          onPress={() => record('cash')}
        />
      </Grow>
      <Grow weight={2}>
        <Button
          block
          label={amount ? `I paid ${formatMoney(amount)}` : 'I paid'}
          disabled={!amount}
          onPress={() => record(methodFor(link !== null))}
        />
      </Grow>
    </Row>
  )

  return { body, footer }
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingVertical: space.xl },
  between: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  shrink: { flex: 1, minWidth: 0 },
  qr: { alignItems: 'center', gap: space.md },
  centre: { textAlign: 'center' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
})
