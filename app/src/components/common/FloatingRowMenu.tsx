import React from 'react';
import { RowActionMenu } from './RowActionMenu';

interface FloatingRowMenuProps {
  title?: string;
  trigger?: React.ReactNode;
  buttonClassName?: string;
  menuClassName?: string;
  iconClassName?: string;
  children: React.ReactNode | ((close: () => void) => React.ReactNode);
}

/**
 * Compatibility wrapper around RowActionMenu so all existing usages
 * benefit from z-[9999] portal rendering, keyboard navigation, and viewport collision detection.
 */
export const FloatingRowMenu: React.FC<FloatingRowMenuProps> = ({
  title = 'More Options',
  trigger,
  buttonClassName,
  menuClassName,
  iconClassName = 'w-4 h-4',
  children,
}) => {
  return (
    <RowActionMenu
      title={title}
      trigger={trigger}
      buttonClassName={buttonClassName}
      menuClassName={menuClassName}
      iconClassName={iconClassName}
    >
      {children}
    </RowActionMenu>
  );
};
