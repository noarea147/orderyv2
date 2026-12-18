/**
 * @ordery/ui — shared web components (shadcn/ui style: Radix primitives + Tailwind).
 * Consumed as source: add `@ordery/ui` to `transpilePackages`, use the Tailwind preset and import
 * `@ordery/ui/styles.css` once. Every component uses logical properties (`ps-*`, `ms-*`, `start-*`,
 * `text-start`) so it mirrors correctly under `dir="rtl"`.
 */
export { cn } from './cn';
export { Button, buttonVariants, type ButtonProps } from './components/button';
export { Input, Textarea, inputClasses, type InputProps, type TextareaProps } from './components/input';
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  NativeSelect,
  type NativeSelectProps,
} from './components/select';
export { Checkbox, Switch } from './components/toggles';
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from './components/dialog';
export {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './components/overlays';
export {
  Badge,
  badgeVariants,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Skeleton,
  Spinner,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type BadgeProps,
  type StateProps,
} from './components/display';
export { Toaster, toast, dismissToast, type ToastOptions, type ToastVariant } from './components/toast';
export { MoneyInput, MoneyLocaleProvider, type MoneyInputProps } from './components/money-input';
export { StarRating, type StarRatingProps } from './components/star-rating';
export {
  FormError,
  FormField,
  Label,
  Pagination,
  firstFieldErrors,
  type FormFieldProps,
  type PaginationProps,
} from './components/form';
