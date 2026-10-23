import { resetEverything, updateMyProfile } from '@baaki/core/store/store'
import { useAppState } from '@baaki/core/store/use-store'
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, StyleSheet, View } from 'react-native'
import { ScreenHeader } from '@/components/groups/header'
import { Button, Field, Rule, Screen, Text } from '@/components/ui'
import { NAME_MAX } from '@/lib/groups/new-group'
import { profileForm } from '@/lib/groups/profile'
import { fonts, space } from '@/theme/tokens'

/**
 * Your name and UPI ID, the ones every group you made or joined shows for you.
 *
 * The site's "You" card as a screen, saved through `updateMyProfile` so the change reaches
 * the seat you hold in each joined group and not just this phone's own person. A UPI ID
 * that does not look like one is refused rather than saved, because the people paying you
 * back would send money to it. Below that, where your data lives, and a way to wipe it.
 */
export default function Profile() {
  const state = useAppState()
  const me = state.people.find((p) => p.id === state.meId)
  const nudges = state.nudges ?? []

  const [nameDraft, setNameDraft] = useState<string | null>(null)
  const [vpaDraft, setVpaDraft] = useState<string | null>(null)
  const form = profileForm(me, { name: nameDraft, vpa: vpaDraft })

  const save = () => {
    if (!form.canSave) return
    updateMyProfile({ name: form.name, vpa: form.vpa })
    setNameDraft(null)
    setVpaDraft(null)
  }

  const reset = () => {
    Alert.alert(
      'Reset everything?',
      'Every group, bill and payment on this phone is deleted, along with your name and UPI ID. People in groups you shared keep their own copies. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset everything',
          style: 'destructive',
          onPress: () => {
            resetEverything()
            router.replace('/')
          },
        },
      ],
    )
  }

  return (
    <Screen
      footer={
        <Button
          block
          label={form.dirty ? 'Save' : 'Saved'}
          disabled={!form.canSave}
          onPress={save}
        />
      }
    >
      <ScreenHeader
        title="You"
        subtitle="Your name and UPI ID, in every group you are in."
      />

      <Field
        label="Your name"
        value={form.name}
        maxLength={NAME_MAX}
        onChangeText={setNameDraft}
        placeholder="Your name"
        autoCapitalize="words"
      />

      <Field
        label="Your UPI ID"
        value={form.vpa}
        onChangeText={setVpaDraft}
        placeholder="Your UPI ID"
        mono
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        error={
          form.vpaLooksWrong
            ? 'That does not look like a UPI ID. Example: dev@okhdfcbank'
            : undefined
        }
      />

      {nudges.length > 0 && (
        <View style={styles.stack}>
          {nudges.map((nudge) => (
            <Text key={nudge.id} variant="small">
              <Text variant="small" style={styles.strong}>
                {nudge.fromName}
              </Text>{' '}
              asked for it in {nudge.groupName}, so they can pay you back.
            </Text>
          ))}
        </View>
      )}

      <Text variant="small" tone="muted">
        A group stays on this device until you share it. Once you do, everyone in it keeps
        their own copy and balances stay in step.
      </Text>

      <Text variant="small" tone="muted">
        Your groups live on this phone. Nothing to sign in to. Signing in, to have them on
        another device or back after reinstalling, comes in a later version.
      </Text>

      <Rule style={styles.gap} />

      <View style={styles.stack}>
        <Text variant="label" tone="muted">
          Start over
        </Text>
        <Text variant="small" tone="muted">
          Wipes every group, bill and payment from this phone.
        </Text>
        <Button kind="quiet" danger label="Reset everything" onPress={reset} />
      </View>
    </Screen>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  gap: { marginVertical: space.sm },
  strong: { fontFamily: fonts.bodyMedium },
})
