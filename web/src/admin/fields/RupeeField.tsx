"use client";

import { FieldLabel, NumberField, useField } from "@payloadcms/ui";
import type { NumberFieldClientComponent } from "payload";
import { rupees } from "../ui/format.ts";

/** An amount of whole rupees. Somebody who may not change it reads "₹1,500" and not the bare number. */
export const RupeeField: NumberFieldClientComponent = (props) =>
  props.readOnly || props.field.admin?.readOnly ? <RupeeText {...props} /> : <NumberField {...props} />;

const RupeeText: NumberFieldClientComponent = ({ field, path }) => {
  const { value } = useField<number>({ path });
  const id = `field-${path.replace(/\./g, "__")}`;
  return (
    <div className="field-type text gym-day-field">
      <FieldLabel htmlFor={id} label={field.label} path={path} required={field.required} />
      <div className="field-type__wrap">
        <input id={id} type="text" value={typeof value === "number" ? rupees(value) : ""} disabled />
      </div>
    </div>
  );
};
