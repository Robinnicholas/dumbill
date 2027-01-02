"use client";

import { FieldDescription, FieldError, FieldLabel, useField } from "@payloadcms/ui";
import type { TextFieldClientComponent } from "payload";
import { isDay } from "../../lib/india.ts";
import { longDay } from "../ui/format.ts";

/**
 * A calendar day, picked with the browser's date input and stored as YYYY-MM-DD.
 * The browser writes it its own way, so a day nobody can change is shown as text like everywhere else.
 */
export const DayField: TextFieldClientComponent = ({ field, path, readOnly }) => {
  const { value, setValue, showError, errorMessage } = useField<string>({ path });
  const locked = readOnly || field.admin?.readOnly;
  const id = `field-${path.replace(/\./g, "__")}`;

  return (
    <div className={`field-type text gym-day-field${showError ? " error" : ""}`}>
      <FieldLabel htmlFor={id} label={field.label} path={path} required={field.required} />
      <div className="field-type__wrap">
        <FieldError message={errorMessage} path={path} showError={showError} />
        {locked ? (
          <input id={id} type="text" value={isDay(value) ? longDay(value) : ""} disabled />
        ) : (
          <input id={id} type="date" value={value ?? ""} onChange={(event) => setValue(event.target.value || null)} />
        )}
      </div>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  );
};
