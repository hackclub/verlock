import { useEffect, useMemo, useState, type KeyboardEvent, type Ref } from "react";

const MAX_OPTIONS = 8;

interface Props {
  id: string;
  programs: string[];
  value: string;
  onChange: (value: string) => void;
  inputRef?: Ref<HTMLInputElement>;
}

function matchPrograms(programs: string[], query: string) {
  const needle = query.trim().toLowerCase();
  const starts: string[] = [];
  const contains: string[] = [];
  for (const name of programs) {
    const lower = name.toLowerCase();
    if (lower.startsWith(needle)) starts.push(name);
    else if (lower.includes(needle)) contains.push(name);
  }
  return starts.concat(contains).slice(0, MAX_OPTIONS);
}

export function ProgramCombobox({ id, programs, value, onChange, inputRef }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const items = useMemo(() => matchPrograms(programs, value), [programs, value]);
  const expanded = open && items.length > 0;
  const listId = `${id}-options`;

  useEffect(() => {
    if (active >= 0) {
      document.getElementById(`${id}-opt-${active}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [active, id]);

  function close() {
    setOpen(false);
    setActive(-1);
  }

  function choose(name: string) {
    onChange(name);
    close();
  }

  function move(delta: number) {
    if (!items.length) return;
    setOpen(true);
    setActive(
      active < 0
        ? delta > 0
          ? 0
          : items.length - 1
        : (active + delta + items.length) % items.length,
    );
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        move(event.key === "ArrowDown" ? 1 : -1);
        break;
      }
      case "Enter":
        if (expanded && active >= 0) {
          event.preventDefault();
          choose(items[active]);
        }
        break;
      case "Escape":
        if (expanded) {
          close();
          event.stopPropagation();
        }
        break;
      case "Tab":
        if (expanded && active >= 0) onChange(items[active]);
        close();
        break;
    }
  }

  return (
    <div className="combo">
      <input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={expanded && active >= 0 ? `${id}-opt-${active}` : undefined}
        value={value}
        required
        minLength={2}
        maxLength={80}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search YSWS programs"
        onChange={(event) => {
          onChange(event.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => {
          setOpen(true);
          setActive(-1);
        }}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      <ul
        id={listId}
        className="combo-list"
        role="listbox"
        aria-label="YSWS program suggestions"
        hidden={!expanded}
      >
        {items.map((name, index) => (
          <li
            key={name}
            id={`${id}-opt-${index}`}
            role="option"
            aria-selected={index === active}
            className={index === active ? "active" : undefined}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(name)}
          >
            {name}
          </li>
        ))}
      </ul>
    </div>
  );
}
