import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { applyPulledGroup, getState } from '@baaki/core/store/store'
import type { InvitePreview } from '@baaki/core/sync/results'
import { Button, Field, Screen, Text } from '@/components/ui'
import { Choice, Choices, Header, Section, Start } from '@/components/settle/bits'
import { api, API_URL } from '@/lib/api'
import { canJoin, localCopyOf, NAME_LIMIT, vpaProblem } from '@/lib/settle/join'

type Stage =
  | { kind: 'loading' }
  | { kind: 'ready'; preview: InvitePreview }
  | { kind: 'refused'; message: string }
  /** No answer at all: offline, or a server without `/api/v1` yet. */
  | { kind: 'unreachable' }

/**
 * The other end of an invite link (`baaki://join/<token>`).
 *
 * You say who you are here. The person who made the group cannot spell your
 * name for you and certainly cannot know your UPI ID, and a UPI ID typed by
 * somebody else is a payment to a stranger waiting to happen. Mirrors the
 * site's `join/[token]/join-flow.tsx`.
 */
export default function Join() {
  const params = useLocalSearchParams<{ token: string }>()
  const token = String(params.token ?? '')
  const [stage, setStage] = useState<Stage>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const [name, setName] = useState('')
  const [vpa, setVpa] = useState('')
  const [seatId, setSeatId] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    api.previewInvite(token).then(
      (preview) => {
        if (!live) return
        if (!preview.ok) {
          setStage({
            kind: 'refused',
            message: preview.message ?? 'That link is not valid.',
          })
          return
        }
        /**
         * Already in, with the group on this phone: there is nothing to ask,
         * so go straight to it. The form is for fixing a name or UPI ID, and
         * that lives in the profile and the group once you are there.
         */
        const local = localCopyOf(getState(), preview)
        if (local) {
          router.replace(`/g/${local}`)
          return
        }
        if (preview.alreadyIn) setName(preview.alreadyIn)
        // Signed in and already gave it in another group: do not ask twice.
        if (preview.knownVpa) setVpa(preview.knownVpa)
        setStage({ kind: 'ready', preview })
      },
      () => {
        if (live) setStage({ kind: 'unreachable' })
      },
    )
    return () => {
      live = false
    }
  }, [token, attempt])

  const join = async () => {
    setBusy(true)
    setProblem(null)
    try {
      const result = await api.joinGroup(token, {
        seatId,
        name: name.trim(),
        vpa: vpa.trim(),
      })
      if (!result.ok || !result.payload) {
        setProblem(result.message ?? 'That did not work.')
        return
      }
      applyPulledGroup(result.payload, result.meId)
      router.replace(`/g/${result.payload.group.id}`)
    } catch {
      setProblem(
        'Baaki could not reach its server, so you have not joined yet. Check your connection and try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (stage.kind === 'loading') {
    return (
      <Screen>
        <Header kicker="You have been invited to a group" title="Checking that link…" />
      </Screen>
    )
  }

  if (stage.kind === 'refused') {
    return (
      <Screen>
        <Header kicker="You have been invited to a group" title={stage.message} />
        <Text tone="muted">Ask whoever runs the group to send the link again.</Text>
        <Start>
          <Button
            kind="quiet"
            label="Go to your groups"
            onPress={() => router.replace('/')}
          />
        </Start>
      </Screen>
    )
  }

  if (stage.kind === 'unreachable') {
    return (
      <Screen>
        <Header
          kicker="You have been invited to a group"
          title="Baaki’s server did not answer"
        />
        {/**
         * Every group you make works on this phone alone, but a shared group
         * lives on the server, so joining one needs it. Said plainly, with
         * the address, because until the app's API is deployed the usual
         * cause is a server that does not have it yet.
         */}
        <Text tone="muted">
          Joining a shared group needs Baaki’s server, and {API_URL} could not be reached.
          Check your connection and try again. Your groups on this phone are untouched.
        </Text>
        <Start>
          <Button
            label="Try again"
            onPress={() => {
              setStage({ kind: 'loading' })
              setAttempt((n) => n + 1)
            }}
          />
        </Start>
        <Start>
          <Button
            kind="bare"
            label="Go to your groups"
            onPress={() => router.replace('/')}
          />
        </Start>
      </Screen>
    )
  }

  const { preview } = stage
  const seats = preview.freeSeats ?? []
  const vpaError = vpaProblem(vpa)

  return (
    <Screen
      footer={
        <Button
          block
          label={preview.alreadyIn ? 'Save and open' : 'Join the group'}
          busy={busy}
          disabled={busy || !canJoin({ name, vpa })}
          onPress={() => void join()}
        />
      }
    >
      <Header
        kicker="You have been invited to a group"
        title={`Join ${preview.groupName ?? 'the group'}`}
      />
      <Text tone="muted">
        {preview.alreadyIn
          ? `You are already ${preview.alreadyIn} here. You can fix your name or UPI ID below.`
          : 'Tell them who you are. This phone becomes you in the group, with no account needed.'}
      </Text>

      {seats.length > 0 && !preview.alreadyIn && (
        <Section label="Are you one of these?">
          <Choices>
            {seats.map((seat) => (
              <Choice
                key={seat.personId}
                label={seat.name}
                picked={seatId === seat.personId}
                onPress={() => {
                  setSeatId(seat.personId)
                  setName(seat.name)
                }}
              />
            ))}
            <Choice
              label="I’m someone new"
              picked={seatId === undefined}
              onPress={() => {
                setSeatId(undefined)
                setName('')
              }}
            />
          </Choices>
          <Text variant="small" tone="muted">
            Names already in the group that nobody has claimed.
          </Text>
        </Section>
      )}

      <Field
        label="Your name"
        value={name}
        onChangeText={setName}
        maxLength={NAME_LIMIT}
        placeholder="Rahul"
        autoCapitalize="words"
        autoFocus={seats.length === 0}
      />

      {/**
       * Not optional. Without it everybody who owes this person has to leave
       * the app, find them some other way and type an amount from memory,
       * which is the thing being fixed. Asked once, here, by the only person
       * who can get it right.
       */}
      <Field
        label="Your UPI ID"
        mono
        value={vpa}
        onChangeText={setVpa}
        placeholder="rahul@okhdfcbank"
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        error={vpaError ?? undefined}
      />
      <Text variant="small" tone="muted">
        {preview.knownVpa
          ? 'From your account. Change it here if this group should use a different one.'
          : 'What people tap to pay you, with the amount already filled in.'}
      </Text>

      {problem ? (
        <Text variant="small" tone="neg">
          {problem}
        </Text>
      ) : null}
    </Screen>
  )
}
