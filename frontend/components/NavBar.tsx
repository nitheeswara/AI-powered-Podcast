"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { useEffect, useMemo, useState } from "react";

import { auth } from "@/lib/firebase";

type BreadcrumbItem = {
  label: string;
  href?: string;
};

function isEpisodeDetailPath(pathname: string): boolean {
  return /^\/episodes\/[^/]+$/.test(pathname);
}

function isSessionDetailPath(pathname: string): boolean {
  return /^\/sessions\/[^/]+$/.test(pathname);
}

function getBreadcrumbs(pathname: string): BreadcrumbItem[] {
  if (pathname === "/dashboard") {
    return [{ label: "Dashboard", href: "/dashboard" }];
  }

  if (pathname === "/episodes/new") {
    return [
      { label: "Dashboard", href: "/dashboard" },
      { label: "New Episode" },
    ];
  }

  if (isEpisodeDetailPath(pathname)) {
    return [
      { label: "Dashboard", href: "/dashboard" },
      { label: "New Episode", href: "/episodes/new" },
      { label: "Script" },
      { label: "Audio" },
      { label: "Video" },
    ];
  }

  if (pathname === "/sessions/new") {
    return [
      { label: "Dashboard", href: "/dashboard" },
      { label: "New Session" },
    ];
  }

  if (isSessionDetailPath(pathname)) {
    return [
      { label: "Dashboard", href: "/dashboard" },
      { label: "New Session", href: "/sessions/new" },
      { label: "Live Session" },
    ];
  }

  if (pathname === "/login") {
    return [{ label: "Login" }];
  }

  if (pathname === "/register") {
    return [{ label: "Register" }];
  }

  return [{ label: "Dashboard", href: "/dashboard" }];
}

export default function NavBar() {
  const pathname = usePathname();
  const router = useRouter();
  const [userEmail, setUserEmail] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setUserEmail(user?.email ?? "");
    });

    return () => unsubscribe();
  }, []);

  const breadcrumbs = useMemo(() => getBreadcrumbs(pathname), [pathname]);

  async function handleSignOut() {
    if (!auth.currentUser || isSigningOut) {
      return;
    }

    setIsSigningOut(true);
    try {
      await signOut(auth);
      router.push("/login");
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-amber-200/15 bg-[#100905]/78 shadow-2xl shadow-black/40 backdrop-blur-2xl">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link
            href="/dashboard"
            className="group inline-flex items-center gap-3 rounded-2xl border border-amber-200/20 bg-amber-100/[0.055] px-4 py-2 text-sm font-semibold text-amber-50 shadow-lg shadow-black/25 transition hover:-translate-y-0.5 hover:border-amber-200/45 hover:bg-amber-500/12"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-300 via-orange-700 to-amber-900 text-xs font-black text-[#1b1008] shadow-lg shadow-black/30 ring-1 ring-amber-100/30"
            >
              P
            </span>
            <span>Podcaste Studio</span>
          </Link>

          <div className="flex items-center gap-3">
            <div className="hidden rounded-2xl border border-white/10 bg-white/[0.045] px-4 py-2 text-sm text-zinc-300 shadow-inner shadow-black/20 sm:block">
              <span className="font-medium text-zinc-100">{userEmail || "Not signed in"}</span>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              disabled={!userEmail || isSigningOut}
              className="rounded-2xl border border-amber-200/25 bg-gradient-to-b from-amber-500 to-orange-900 px-4 py-2 text-sm font-semibold text-white shadow-lg shadow-black/25 transition hover:-translate-y-0.5 hover:from-amber-400 hover:to-orange-800 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0"
            >
              {isSigningOut ? "Signing Out..." : "Sign Out"}
            </button>
          </div>
        </div>

        <div className="border-t border-white/10 py-3">
          <nav className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
            {breadcrumbs.map((item, index) => {
              const isCurrent = index === breadcrumbs.length - 1;

              return (
                <div key={`${item.label}-${index}`} className="flex items-center gap-2">
                  {item.href && !isCurrent ? (
                    <Link href={item.href} className="transition hover:text-zinc-100">
                      {item.label}
                    </Link>
                  ) : (
                    <span className={isCurrent ? "font-semibold text-amber-200" : "text-zinc-300"}>
                      {item.label}
                    </span>
                  )}
                  {index < breadcrumbs.length - 1 ? <span className="text-zinc-600">/</span> : null}
                </div>
              );
            })}
          </nav>
        </div>
      </div>
    </header>
  );
}
