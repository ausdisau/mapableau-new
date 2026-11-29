export default function LoginAccessLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-md px-4 py-10 sm:py-14">{children}</div>
  );
}
