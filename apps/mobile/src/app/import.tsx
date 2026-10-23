import { formatMoney } from '@baaki/core/format'
import { parseSplitwiseCsv, type ImportResult } from '@baaki/core/import-splitwise'
import { importGroup, setMyName } from '@baaki/core/store/store'
import { useAppState } from '@baaki/core/store/use-store'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { router } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Choices } from '@/components/groups/choices'
import { ScreenHeader } from '@/components/groups/header'
import { Button, Card, Field, Screen, Text } from '@/components/ui'
import { isUnnamed } from '@/lib/groups/home'
import { billCount, groupNameFromFile, guessMe, importTotal } from '@/lib/groups/import'
import { NAME_MAX } from '@/lib/groups/new-group'
import { space } from '@/theme/tokens'

/**
 * What the picker offers. Android file managers label a CSV several ways (and a download
 * from an email often as a plain binary), so the filter is wide rather than one MIME type
 * that hides the file somebody is looking for. A wrong file is caught by the parser.
 */
const CSV_TYPES = [
  'text/*',
  'application/csv',
  'application/vnd.ms-excel',
  'application/octet-stream',
]

/**
 * Bring a group over from Splitwise, from the CSV their group export produces.
 *
 * The site's import sheet as a screen. Nothing is written until the file has been read and
 * what it holds has been shown (bills, total, people, which one is you), because an import
 * that silently guesses is worse than one that asks. Pasting the text is there for when the
 * file is somewhere the picker cannot reach, such as an email body.
 */
export default function Import() {
  const state = useAppState()
  const me = state.people.find((p) => p.id === state.meId)
  const myName = isUnnamed(me) ? '' : (me?.name ?? '')

  const [parsed, setParsed] = useState<ImportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [groupName, setGroupName] = useState('')
  const [meName, setMeName] = useState('')
  const [picking, setPicking] = useState(false)
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')

  const read = (text: string, fileName?: string) => {
    setError(null)
    try {
      const result = parseSplitwiseCsv(text)
      setParsed(result)
      setGroupName(groupNameFromFile(fileName))
      setMeName(guessMe(result.people, myName))
    } catch (cause) {
      setParsed(null)
      setError(cause instanceof Error ? cause.message : 'That file could not be read.')
    }
  }

  const pick = async () => {
    setPicking(true)
    setError(null)
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: CSV_TYPES,
        copyToCacheDirectory: true,
      })
      if (picked.canceled) return
      const asset = picked.assets[0]
      read(await new File(asset.uri).text(), asset.name)
    } catch {
      setParsed(null)
      setError('That file could not be opened. Try picking it again, or paste its text.')
    } finally {
      setPicking(false)
    }
  }

  const bring = () => {
    if (!parsed) return
    // A phone with no name yet has just said which exported person it is, so it takes
    // that name rather than staying nameless in the group it brings in.
    if (!myName && meName) setMyName(meName)
    const group = importGroup({
      name: groupName,
      currency: parsed.currency,
      people: parsed.people,
      meName,
      rows: parsed.rows,
    })
    router.replace(`/g/${group.id}`)
  }

  return (
    <Screen
      footer={
        parsed ? (
          <Button block label={`Import ${billCount(parsed.rows.length)}`} onPress={bring} />
        ) : (
          <Button block label="Pick the exported file" busy={picking} onPress={pick} />
        )
      }
    >
      <ScreenHeader
        title="Import from Splitwise"
        subtitle="Open a group there, Settings, Export as spreadsheet, then pick the file here."
      />

      {parsed && (
        <Button kind="quiet" label="Pick a different file" busy={picking} onPress={pick} />
      )}

      {pasting ? (
        <View style={styles.stack}>
          <Field
            label="The exported text"
            value={pasted}
            onChangeText={setPasted}
            placeholder="Date,Description,Category,Cost,Currency,…"
            multiline
            mono
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.paste}
            textAlignVertical="top"
          />
          <Button
            kind="quiet"
            label="Read it"
            disabled={!pasted.trim()}
            onPress={() => read(pasted)}
          />
        </View>
      ) : (
        <Button
          kind="bare"
          label="Paste the text instead"
          onPress={() => setPasting(true)}
        />
      )}

      {error ? <Text tone="neg">{error}</Text> : null}

      {parsed && (
        <>
          <Card>
            <Text variant="label" tone="muted">
              Found
            </Text>
            <Text>
              {billCount(parsed.rows.length)} worth{' '}
              <Text variant="mono">{formatMoney(importTotal(parsed))}</Text>, between{' '}
              {parsed.people.join(', ')}.
            </Text>
          </Card>

          <Field
            label="Group name"
            value={groupName}
            maxLength={NAME_MAX}
            onChangeText={setGroupName}
            placeholder="Goa trip"
          />

          <Choices
            label="Which one is you"
            hint="Your existing history stays attached to you rather than to a copy."
            options={parsed.people.map((name) => ({ value: name, label: name }))}
            value={meName}
            onChange={setMeName}
          />

          {parsed.warnings.length > 0 && (
            <Card>
              {parsed.warnings.map((warning) => (
                <Text key={warning} variant="small" tone="muted">
                  {warning}
                </Text>
              ))}
            </Card>
          )}

          <Text variant="small" tone="muted">
            Every balance comes across exactly. Their export records what each person came
            out by on a bill rather than how it was divided, so an even split is recovered
            as one and anything else is reconstructed to the same balances.
          </Text>
        </>
      )}
    </Screen>
  )
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  paste: { minHeight: 140, paddingVertical: space.md },
})
