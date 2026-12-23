'use client';
import type { ComponentProps, ChangeEvent, CompositionEvent } from 'react';
import { displayUsername } from '@/domain/credentials';

export function UsernameInput({ onChange, onCompositionEnd, ...props }: ComponentProps<'input'>) {
  function normalize(event: ChangeEvent<HTMLInputElement> | CompositionEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const { value, selectionStart, selectionEnd, selectionDirection } = input;
    input.value = displayUsername(value);
    if (selectionStart !== null && selectionEnd !== null)
      input.setSelectionRange(
        displayUsername(value.slice(0, selectionStart)).length,
        displayUsername(value.slice(0, selectionEnd)).length,
        selectionDirection ?? undefined,
      );
    onChange?.({ ...event, target: input });
  }
  return (
    <input
      {...props}
      type="text"
      autoCapitalize="characters"
      spellCheck={false}
      onChange={(event) => {
        if (!(event.nativeEvent as InputEvent).isComposing) normalize(event);
      }}
      onCompositionEnd={(event) => {
        normalize(event);
        onCompositionEnd?.(event);
      }}
    />
  );
}
