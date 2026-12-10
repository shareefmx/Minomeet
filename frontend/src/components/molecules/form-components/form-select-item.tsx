// SPDX-FileCopyrightText: 2026 Muhammed Shareef (shareefmx) and Minomeet contributors
// SPDX-License-Identifier: MIT

import {
  FormField,
  FormItem,
  FormLabel,
  FormControl,
  FormMessage,
} from '@/components/ui/form';
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
  SelectGroup,
  SelectLabel,
} from '@/components/ui/select';
import type { Control, FieldValues, Path } from 'react-hook-form';
type ISelectItemProps<TFieldValues extends FieldValues> = {
  name: Path<TFieldValues>;
  placeholder: string;
  control: Control<TFieldValues>;
  label: string;
  formStyle: string;
  formLabelStyle: string;
  formControlStyle: string;
  formMessageStyle: string;
  options: { label: string; value: string }[];
  selectLabel: string;
  defaultValue: string;
};

export const FormSelectItem = <TFieldValues extends FieldValues,>({
  name,
  placeholder,
  control,
  label,
  formStyle,
  formLabelStyle,
  formControlStyle,
  formMessageStyle,
  options,
  selectLabel,
  defaultValue,
}: ISelectItemProps<TFieldValues>) => {
  return (
    <div>
      <FormField
        control={control} // Use the control prop passed from the parent
        name={name}
        render={({ field }) => (
          <FormItem
          // className={formStyle}
          >
            <div className={formStyle}>
              <FormLabel className={formLabelStyle}>{label}</FormLabel>
              <FormControl className={formControlStyle}>
                <Select
                  onValueChange={field.onChange}
                  value={field.value}
                  defaultValue={defaultValue}
                >
                  <FormControl>
                    <SelectTrigger className="focus:ring-transparent">
                      <SelectValue placeholder={placeholder} />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    <SelectGroup>
                      <SelectLabel>{selectLabel}</SelectLabel>
                      {options.map((item, i) => (
                        <SelectItem
                          key={`${item}+${i}`}
                          value={item.value}
                          className="hover:bg-slate-100 cursor-pointer"
                        >
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </FormControl>
            </div>
            <FormMessage className={formMessageStyle} />
          </FormItem>
        )}
      />
    </div>
  );
};
