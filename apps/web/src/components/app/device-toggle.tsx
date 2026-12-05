'use client';

import { Monitor, Smartphone } from 'lucide-react';
import type { ReactElement } from 'react';

import { SegmentedControl } from '@/components/ui/segmented-control';

export type DeviceChoice = 'desktop' | 'mobile';

export interface DeviceToggleProps {
  value: DeviceChoice;
  onValueChange: (device: DeviceChoice) => void;
  /** The group's name: "Device". */
  label: string;
  desktopLabel: string;
  mobileLabel: string;
}

/** The Desktop and Mobile switch of a page's header: icons only, one device at a time. */
export function DeviceToggle({
  value,
  onValueChange,
  label,
  desktopLabel,
  mobileLabel,
}: DeviceToggleProps): ReactElement {
  return (
    <SegmentedControl<DeviceChoice>
      semantics="view"
      label={label}
      value={value}
      onValueChange={onValueChange}
      size="sm"
      iconOnly
      items={[
        { value: 'desktop', label: desktopLabel, icon: Monitor },
        { value: 'mobile', label: mobileLabel, icon: Smartphone },
      ]}
    />
  );
}
