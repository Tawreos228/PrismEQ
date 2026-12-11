import { useRef, useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "value" | "onChange" | "min" | "max" | "step"> & {
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (value: number) => void;
};

export function DraftNumberInput({ value, min, max, step, onCommit, ...props }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const cancel = useRef(false);

  const parse = () => {
    const text = draft?.trim().replace(",", ".");
    if (!text || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  };

  const commit = (number: number) => {
    const next = Math.max(min, Math.min(max, number));
    if (next !== value) onCommit(next);
  };

  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={draft ?? String(value)}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        const number = parse();
        if (!cancel.current && number !== null) commit(number);
        cancel.current = false;
        setDraft(null);
      }}
      onKeyDown={(event) => {
        switch (event.key) {
          case "Escape":
            event.stopPropagation();
            cancel.current = true;
            event.currentTarget.blur();
            break;
          case "Enter":
            event.preventDefault();
            event.currentTarget.blur();
            break;
          case "ArrowUp":
          case "ArrowDown": {
            event.preventDefault();
            const delta = event.key === "ArrowUp" ? step : -step;
            setDraft(null);
            commit(Number(((parse() ?? value) + delta).toFixed(8)));
            break;
          }
        }
      }}
    />
  );
}
