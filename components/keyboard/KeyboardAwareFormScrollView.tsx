import React, { forwardRef } from 'react';
import { Platform, ScrollView, type ScrollViewProps } from 'react-native';
import {
  KeyboardAwareScrollView,
  type KeyboardAwareScrollViewProps,
  type KeyboardAwareScrollViewRef,
} from 'react-native-keyboard-controller';

export type KeyboardAwareFormScrollViewProps = KeyboardAwareScrollViewProps;
export type KeyboardAwareFormScrollViewRef = KeyboardAwareScrollViewRef;

export const KeyboardAwareFormScrollView = forwardRef<
  KeyboardAwareFormScrollViewRef,
  React.PropsWithChildren<KeyboardAwareFormScrollViewProps>
>(
  (
    {
      bottomOffset = 28,
      extraKeyboardSpace = 16,
      keyboardShouldPersistTaps = 'handled',
      showsVerticalScrollIndicator = false,
      children,
      ...rest
    },
    ref
  ) => {
    if (Platform.OS === 'web') {
      return (
        <ScrollView
          ref={ref as any}
          keyboardShouldPersistTaps={keyboardShouldPersistTaps}
          showsVerticalScrollIndicator={showsVerticalScrollIndicator}
          {...(rest as ScrollViewProps)}
        >
          {children}
        </ScrollView>
      );
    }

    return (
      <KeyboardAwareScrollView
        ref={ref}
        bottomOffset={bottomOffset}
        extraKeyboardSpace={extraKeyboardSpace}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        showsVerticalScrollIndicator={showsVerticalScrollIndicator}
        {...rest}
      >
        {children}
      </KeyboardAwareScrollView>
    );
  }
);

KeyboardAwareFormScrollView.displayName = 'KeyboardAwareFormScrollView';
