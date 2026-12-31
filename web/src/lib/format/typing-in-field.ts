export function typingInField(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) return target.value.trim() !== "";
  if (target instanceof HTMLInputElement) {
    return (
      !["checkbox", "radio", "button", "submit", "range"].includes(target.type) && target.value.trim() !== ""
    );
  }
  return (
    target instanceof HTMLElement && target.isContentEditable && (target.textContent ?? "").trim() !== ""
  );
}
