import { Spinner } from '@ordery/ui';

export default function Loading() {
  return (
    <div className="flex min-h-[50dvh] items-center justify-center">
      <Spinner />
    </div>
  );
}
