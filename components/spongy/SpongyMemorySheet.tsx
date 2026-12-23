import React, { useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import useTheme from '@/hooks/useTheme';
import { KeyboardBottomInset, KeyboardModalSheet } from '@/components/keyboard';
import { fillColor, modeColor, textOn } from '@/utils/colorUtils';

interface SpongyMemorySheetProps {
  visible: boolean;
  onClose: () => void;
  memories: any[];
  userId: string;
  isArabic: boolean;
  onUpsert: (args: {
    userId: string;
    kind: string;
    key: string;
    value: string;
    source: 'intro' | 'conversation' | 'inferred';
    isUserConfirmed: boolean;
  }) => void;
  onDelete: (id: string) => void;
}

export const SpongyMemorySheet: React.FC<SpongyMemorySheetProps> = ({
  visible,
  onClose,
  memories,
  userId,
  isArabic,
  onUpsert,
  onDelete,
}) => {
  const { colors, isDarkMode } = useTheme();
  const [newKey, setNewKey] = useState('');
  const [newVal, setNewVal] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');

  const addFill = fillColor('#e5f19d', isDarkMode);
  const addInk = textOn(addFill, '#16270E', '#FFFFFF');

  const handleAdd = () => {
    if (!newKey.trim() || !newVal.trim()) return;
    Haptics.selectionAsync();
    onUpsert({
      userId,
      kind: 'rule',
      key: newKey.trim(),
      value: newVal.trim(),
      source: 'conversation',
      isUserConfirmed: true,
    });
    setNewKey('');
    setNewVal('');
  };

  return (
    <KeyboardModalSheet
      variant="sheet"
      visible={visible}
      onClose={onClose}
      backdropColor="rgba(14,15,20,0.7)"
    >
      <View
        style={[
          styles.sheet,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
          <View style={[styles.header, isArabic && styles.rowRtl]}>
            <View style={[styles.titleRow, isArabic && styles.rowRtl]}>
              <Ionicons name="albums-outline" size={20} color={modeColor('#dbd4fd', isDarkMode)} />
              <Text style={[styles.title, { color: colors.text }]}>
                {isArabic ? 'ذاكرة سبونجي' : 'Spongy Memory'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <Ionicons name="close" size={22} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <Text style={[styles.sub, { color: colors.textMuted }]}>
            {isArabic
              ? 'كل ما يعرفه سبونجي عنك — شفاف وقابل للتعديل أو الحذف في أي وقت.'
              : 'Everything Spongy remembers about you — edit or delete anytime.'}
          </Text>

          <ScrollView style={styles.list} contentContainerStyle={{ gap: 8 }} keyboardShouldPersistTaps="handled">
            {memories.length === 0 ? (
              <Text style={[styles.empty, { color: colors.textMuted }]}>
                {isArabic ? 'لا توجد ذكريات محفوظة بعد.' : 'No memories saved yet.'}
              </Text>
            ) : (
              memories.map((m) => (
                <View
                  key={m._id}
                  style={[
                    styles.item,
                    { backgroundColor: colors.surfaceHigh, borderColor: colors.border },
                  ]}
                >
                  <View style={[styles.itemTop, isArabic && styles.rowRtl]}>
                    <Text style={[styles.itemKey, { color: modeColor('#dbd4fd', isDarkMode) }]}>
                      {m.key.replace(/_/g, ' ')}
                    </Text>
                    <View style={[styles.itemActions, isArabic && styles.rowRtl]}>
                      <TouchableOpacity
                        onPress={() => {
                          if (editingId === m._id) {
                            onUpsert({
                              userId,
                              kind: m.kind,
                              key: m.key,
                              value: editVal,
                              source: m.source,
                              isUserConfirmed: true,
                            });
                            setEditingId(null);
                          } else {
                            setEditingId(m._id);
                            setEditVal(m.value);
                          }
                        }}
                      >
                        <Ionicons
                          name={editingId === m._id ? 'checkmark-circle' : 'create-outline'}
                          size={18}
                          color={colors.textMuted}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => {
                          Haptics.selectionAsync();
                          onDelete(m._id);
                        }}
                      >
                        <Ionicons name="trash-outline" size={18} color={isDarkMode ? '#FB7185' : '#BB2441'} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {editingId === m._id ? (
                    <TextInput
                      value={editVal}
                      onChangeText={setEditVal}
                      style={[
                        styles.editInput,
                        { color: colors.text, borderColor: colors.border, backgroundColor: colors.surface },
                      ]}
                    />
                  ) : (
                    <Text style={[styles.itemVal, { color: colors.text }]}>{m.value}</Text>
                  )}
                </View>
              ))
            )}
          </ScrollView>

          <KeyboardBottomInset closedPadding={20} openedPadding={12} style={[styles.addBox, { borderTopColor: colors.border }]}>
            <TextInput
              value={newKey}
              onChangeText={setNewKey}
              placeholder={isArabic ? 'القاعدة أو العنوان' : 'Fact or rule key'}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border, color: colors.text },
              ]}
            />
            <TextInput
              value={newVal}
              onChangeText={setNewVal}
              placeholder={isArabic ? 'القيمة' : 'Value'}
              placeholderTextColor={colors.textMuted}
              style={[
                styles.input,
                { backgroundColor: colors.surfaceHigh, borderColor: colors.border, color: colors.text },
              ]}
            />
            <TouchableOpacity
              onPress={handleAdd}
              style={[styles.addBtn, { backgroundColor: addFill }]}
            >
              <Ionicons name="add" size={18} color={addInk} />
              <Text style={[styles.addText, { color: addInk }]}>
                {isArabic ? 'إضافة للذاكرة' : 'Add to Memory'}
              </Text>
            </TouchableOpacity>
          </KeyboardBottomInset>
      </View>
    </KeyboardModalSheet>
  );
};

const styles = StyleSheet.create({
  sheet: {
    width: '100%',
    maxHeight: '100%',
    flexShrink: 1,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    paddingHorizontal: 24,
    paddingTop: 24,
    gap: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  rowRtl: {
    flexDirection: 'row-reverse',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 4,
  },
  sub: {
    fontSize: 12,
    lineHeight: 18,
  },
  list: {
    maxHeight: 280,
  },
  empty: {
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 24,
  },
  item: {
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  itemTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemKey: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  itemActions: {
    flexDirection: 'row',
    gap: 12,
  },
  itemVal: {
    fontSize: 14,
    fontWeight: '600',
  },
  editInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 13,
    marginTop: 4,
  },
  addBox: {
    borderTopWidth: 1,
    paddingTop: 16,
    gap: 8,
  },
  input: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 13,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 16,
  },
  addText: {
    fontSize: 13,
    fontWeight: '800',
  },
});
