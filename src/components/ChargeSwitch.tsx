/**
 * One on/off row for a charge ("Add service charge", "Add SST").
 * Used on the scan review screen and the bill screen, so both look and
 * behave the same.
 */

import { StyleSheet, Switch, Text, View } from 'react-native';
import { colors, text } from '../lib/theme';

export function ChargeSwitch(props: {
  label: string;
  /** Shown under the label, e.g. "RM 3.44 from the receipt" */
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.row, props.disabled && { opacity: 0.5 }]}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={text.body}>{props.label}</Text>
        {props.hint ? <Text style={[text.muted, { marginTop: 2 }]}>{props.hint}</Text> : null}
      </View>
      <Switch
        value={props.value}
        onValueChange={props.onChange}
        disabled={props.disabled}
        trackColor={{ true: colors.primary, false: colors.line }}
        thumbColor={colors.ink}
        accessibilityLabel={props.label}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
});
