import Link from "next/link";

export function AccessParkingLink() {
  return (
    <Link
      href="/access/parking"
      className="inline-flex min-h-11 items-center rounded-xl bg-[#005B7F] px-4 font-semibold text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#005B7F]"
    >
      Find accessible parking
    </Link>
  );
}
