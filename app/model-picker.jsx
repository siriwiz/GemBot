import { ActionMenu, MenuItem } from "./menus";
import { ModelLogo } from "./model-logo";

export function ModelPicker({ label, options, value, emptyLabel, choose, disabled }) {
  const selected = options.find(option => option.value === value);
  return <div className="model-picker">
    <span className="model-picker-label">{label}</span>
    <ActionMenu label={label} className="model-picker-trigger" caret disabled={disabled} trigger={
      <><ModelLogo provider={selected?.provider} model={selected?.model} /><span>{selected?.label || emptyLabel}</span></>
    }>
      {options.map(option => <MenuItem key={option.value} selected={option.value === value} onClick={() => choose(option.value)}>
        <ModelLogo provider={option.provider} model={option.model} />
        {option.detail ? <span className="menu-agent-label"><strong>{option.label}</strong><small>{option.detail}</small></span> : <span>{option.label}</span>}
      </MenuItem>)}
    </ActionMenu>
  </div>;
}
