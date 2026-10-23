import { SUPPORTED_CURRENCIES } from '@baaki/core/fx'
import { addPerson, createGroup, setMyName } from '@baaki/core/store/store'
import { useAppState } from '@baaki/core/store/use-store'
import { router } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Choices } from '@/components/groups/choices'
import { ScreenHeader } from '@/components/groups/header'
import { Button, Field, Rule, Screen, Text } from '@/components/ui'
import { isUnnamed } from '@/lib/groups/home'
import { addNames, currencyLabel, NAME_MAX } from '@/lib/groups/new-group'
import { space } from '@/theme/tokens'

const CURRENCIES = SUPPORTED_CURRENCIES.map((code) => ({
  value: code,
  label: currencyLabel(code),
}))

/**
 * Start a group: its name, its currency and who else is in it.
 *
 * The site's "New group" sheet as a screen. You are always in the group; the others are
 * optional, since sending the group link lets each person put in their own name and UPI ID.
 * A device with no name yet is asked for one here, because it is what everybody else in
 * the group sees beside the money.
 */
export default function NewGroup() {
  const state = useAppState()
  const me = state.people.find((p) => p.id === state.meId)
  const unnamed = isUnnamed(me)

  const [myName, setMyNameDraft] = useState('')
  const [name, setName] = useState('')
  const [currency, setCurrency] = useState('INR')
  const [people, setPeople] = useState<string[]>([])
  const [typed, setTyped] = useState('')

  const add = () => {
    setPeople((list) => addNames(list, typed))
    setTyped('')
  }

  const canCreate = name.trim() !== '' && (!unnamed || myName.trim() !== '')

  const create = () => {
    if (!canCreate) return
    if (unnamed) setMyName(myName.trim())
    // A name typed but not yet added is meant to be in the group, not lost.
    const others = addNames(people, typed)
    const memberIds = [state.meId, ...others.map((other) => addPerson(other).id)]
    const group = createGroup(name, currency, memberIds)
    router.replace(`/g/${group.id}`)
  }

  return (
    <Screen
      footer={<Button block label="Create group" disabled={!canCreate} onPress={create} />}
    >
      <ScreenHeader
        title="New group"
        subtitle="Name it after the trip, the flat, or the people."
      />

      {unnamed && (
        <View style={styles.field}>
          <Field
            label="Your name"
            value={myName}
            maxLength={NAME_MAX}
            onChangeText={setMyNameDraft}
            placeholder="Dev"
            autoFocus
            autoCapitalize="words"
            returnKeyType="next"
          />
          <Text variant="small" tone="muted">
            It is what everybody else in the group sees beside the money.
          </Text>
        </View>
      )}

      <Field
        label="Group name"
        value={name}
        maxLength={NAME_MAX}
        onChangeText={setName}
        placeholder="Goa trip"
        autoFocus={!unnamed}
        autoCapitalize="sentences"
        returnKeyType="next"
      />

      <View style={styles.field}>
        <View style={styles.addRow}>
          <View style={styles.grow}>
            <Field
              label="Who else is in it"
              value={typed}
              onChangeText={setTyped}
              placeholder="Priya, Rahul, Aman"
              autoCapitalize="words"
              returnKeyType="done"
              submitBehavior="submit"
              onSubmitEditing={add}
            />
          </View>
          <Button kind="quiet" label="Add" disabled={!typed.trim()} onPress={add} />
        </View>
        <Text variant="small" tone="muted">
          Optional. Leave it empty and send them the group link instead: whoever opens it
          puts in their own name and UPI ID.
        </Text>
      </View>

      <View>
        <PersonLine name={unnamed ? myName.trim() || 'You' : `${me?.name} (you)`} />
        {people.map((person) => (
          <PersonLine
            key={person}
            name={person}
            onRemove={() => setPeople((list) => list.filter((p) => p !== person))}
          />
        ))}
      </View>

      <Choices
        label="Currency"
        hint="Balances for this group are carried in this currency. A single bill can still be spent in another one."
        options={CURRENCIES}
        value={currency}
        onChange={setCurrency}
      />
    </Screen>
  )
}

/** One person on the way into the group; everyone but you can be taken back out. */
function PersonLine({ name, onRemove }: { name: string; onRemove?: () => void }) {
  return (
    <>
      <View style={styles.person}>
        <Text style={styles.grow} numberOfLines={1}>
          {name}
        </Text>
        {onRemove ? (
          <Button
            kind="bare"
            label="Remove"
            accessibilityLabel={`Remove ${name}`}
            onPress={onRemove}
          />
        ) : (
          <Text variant="label" tone="muted">
            Always in it
          </Text>
        )}
      </View>
      <Rule />
    </>
  )
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  addRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  grow: { flex: 1, minWidth: 0 },
  person: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 44,
  },
})
