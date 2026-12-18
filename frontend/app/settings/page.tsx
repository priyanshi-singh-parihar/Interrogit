"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  CreditCard,
  Download,
  KeyRound,
  Loader2,
  LogOut,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  User,
  Eraser,
} from "lucide-react";
import Sidebar from "@/components/Sidebar";
import TopBar from "@/components/TopBar";
import RubricModal from "@/components/RubricModal";
import { getSupabaseClient, useRequireAuth } from "@/lib/supabase";
import {
  ApiError,
  clearUserCache,
  deleteAccount,
  exportUserData,
  getMe,
  revokeSessions,
  updatePreferences,
  updateProfile,
  uploadAvatar,
  type MeResponse,
  type UserPreferences,
  type UserProfile,
} from "@/lib/api";

type TabId = "profile" | "auth" | "defence" | "usage" | "danger";

const TABS: {
  id: TabId;
  num: string;
  label: string;
  badgeBg: string;
  badgeText: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: "profile", num: "01", label: "Profile", badgeBg: "bg-[#DBEAFE]", badgeText: "text-[#1D4ED8]", icon: User },
  { id: "auth", num: "02", label: "Auth & Sessions", badgeBg: "bg-[#FEE2E2]", badgeText: "text-[#B91C1C]", icon: KeyRound },
  { id: "defence", num: "03", label: "Defence Defaults", badgeBg: "bg-[#E0E7FF]", badgeText: "text-[#4338CA]", icon: Sliders },
  { id: "usage", num: "04", label: "Usage & Billing", badgeBg: "bg-[#FEF3C7]", badgeText: "text-[#B45309]", icon: CreditCard },
  { id: "danger", num: "05", label: "Notifications & Danger", badgeBg: "bg-[#F3F4F6]", badgeText: "text-[#1F1F1D]", icon: Bell },
];

const TIMEZONES = [
  "UTC",
  "Asia/Kolkata",
  "America/New_York",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Singapore",
  "Asia/Tokyo",
];

function getInitials(handle: string, email: string): string {
  const source = (handle || email || "U").trim();
  const parts = source.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export default function SettingsPage() {
  const router = useRouter();
  const { session, checking } = useRequireAuth();
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<TabId>("profile");
  const [me, setMe] = useState<MeResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [profileForm, setProfileForm] = useState<UserProfile>({
    handle: "",
    bio: "",
    role_headline: "",
    org_tag: "",
    timezone: "UTC",
    avatar_url: null,
  });

  const [prefsForm, setPrefsForm] = useState<UserPreferences>({
    question_depth: "deep",
    rubric_view: "detailed",
    code_evidence_detail: "snippet",
    target_question_count: 8,
    adaptive_cap: 12,
    auto_follow_up: true,
    notify_report_ready: true,
    notify_weekly_digest: false,
    notify_weak_topic_alerts: true,
    last_exported_at: null,
    last_cache_cleared_at: null,
  });

  const [saving, setSaving] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);

  const [revoking, setRevoking] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);

  const [rubricOpen, setRubricOpen] = useState(false);

  const loadAccount = useCallback(async () => {
    try {
      const data = await getMe();
      setMe(data);
      setProfileForm(data.profile);
      setPrefsForm(data.preferences);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof ApiError ? err.message : "Could not load account settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!checking && session) {
      loadAccount();
    }
  }, [checking, session, loadAccount]);

  const isProfileDirty = useMemo(() => {
    if (!me) return false;
    return (
      profileForm.handle !== me.profile.handle ||
      profileForm.bio !== me.profile.bio ||
      profileForm.role_headline !== me.profile.role_headline ||
      profileForm.org_tag !== me.profile.org_tag ||
      profileForm.timezone !== me.profile.timezone
    );
  }, [me, profileForm]);

  const isPrefsDirty = useMemo(() => {
    if (!me) return false;
    return (
      prefsForm.question_depth !== me.preferences.question_depth ||
      prefsForm.rubric_view !== me.preferences.rubric_view ||
      prefsForm.code_evidence_detail !== me.preferences.code_evidence_detail ||
      prefsForm.target_question_count !== me.preferences.target_question_count ||
      prefsForm.adaptive_cap !== me.preferences.adaptive_cap ||
      prefsForm.auto_follow_up !== me.preferences.auto_follow_up ||
      prefsForm.notify_report_ready !== me.preferences.notify_report_ready ||
      prefsForm.notify_weekly_digest !== me.preferences.notify_weekly_digest ||
      prefsForm.notify_weak_topic_alerts !== me.preferences.notify_weak_topic_alerts
    );
  }, [me, prefsForm]);

  const hasUnsavedChanges = isProfileDirty || isPrefsDirty;

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasUnsavedChanges]);

  const handleTabSwitch = (nextTab: TabId) => {
    if (nextTab === activeTab) return;
    if (hasUnsavedChanges) {
      const ok = window.confirm("You have unsaved changes. Switch tabs without saving?");
      if (!ok) return;
      if (me) {
        setProfileForm(me.profile);
        setPrefsForm(me.preferences);
      }
    }
    setActionMsg(null);
    setActionErr(null);
    setActiveTab(nextTab);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    setActionErr(null);
    setSaving(true);
    try {
      const updated = await updateProfile({
        handle: profileForm.handle,
        bio: profileForm.bio,
        role_headline: profileForm.role_headline,
        org_tag: profileForm.org_tag,
        timezone: profileForm.timezone,
      });
      setMe((prev) => (prev ? { ...prev, profile: updated } : prev));
      setProfileForm(updated);
      setActionMsg("Profile saved.");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Failed to save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    setActionErr(null);
    setSaving(true);
    try {
      const updated = await updatePreferences({
        question_depth: prefsForm.question_depth,
        rubric_view: prefsForm.rubric_view,
        code_evidence_detail: prefsForm.code_evidence_detail,
        target_question_count: prefsForm.target_question_count,
        adaptive_cap: Math.max(prefsForm.target_question_count, prefsForm.adaptive_cap),
        auto_follow_up: prefsForm.auto_follow_up,
        notify_report_ready: prefsForm.notify_report_ready,
        notify_weekly_digest: prefsForm.notify_weekly_digest,
        notify_weak_topic_alerts: prefsForm.notify_weak_topic_alerts,
      });
      setMe((prev) => (prev ? { ...prev, preferences: updated } : prev));
      setPrefsForm(updated);
      setActionMsg("Preferences saved.");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Failed to save preferences.");
    } finally {
      setSaving(false);
    }
  };

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setActionMsg(null);
    setActionErr(null);
    setUploadingAvatar(true);
    try {
      const res = await uploadAvatar(file);
      setProfileForm((prev) => ({ ...prev, avatar_url: res.avatar_url }));
      setMe((prev) =>
        prev ? { ...prev, profile: { ...prev.profile, avatar_url: res.avatar_url } } : prev
      );
      setActionMsg("Avatar uploaded.");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Failed to upload avatar.");
    } finally {
      setUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = "";
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseClient();
    await supabase.auth.signOut();
    router.replace("/login");
  };

  const handleRevokeSessions = async () => {
    setActionMsg(null);
    setActionErr(null);
    setRevoking(true);
    try {
      await revokeSessions();
      const supabase = getSupabaseClient();
      await supabase.auth.signOut();
      router.replace("/login");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Could not revoke sessions.");
      setRevoking(false);
    }
  };

  const handleExportData = async () => {
    setActionMsg(null);
    setActionErr(null);
    setExporting(true);
    try {
      const payload = await exportUserData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `interrogit-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setActionMsg("JSON export downloaded.");
      await loadAccount();
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Failed to export data.");
    } finally {
      setExporting(false);
    }
  };

  const handleClearCache = async () => {
    setActionMsg(null);
    setActionErr(null);
    setClearingCache(true);
    try {
      const res = await clearUserCache();
      if (typeof window !== "undefined") {
        const keysToRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && !k.startsWith("sb-")) keysToRemove.push(k);
        }
        keysToRemove.forEach((k) => window.localStorage.removeItem(k));
      }
      setPrefsForm((prev) => ({ ...prev, last_cache_cleared_at: res.cleared_at }));
      setActionMsg("Local UI cache cleared.");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Failed to clear cache.");
    } finally {
      setClearingCache(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setActionMsg(null);
    setActionErr(null);
    setDeleting(true);
    try {
      await deleteAccount(deleteText);
      const supabase = getSupabaseClient();
      await supabase.auth.signOut();
      router.replace("/login");
    } catch (err) {
      setActionErr(err instanceof ApiError ? err.message : "Account deletion failed.");
      setDeleting(false);
    }
  };

  if (checking || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F6]">
        <Loader2 className="h-6 w-6 animate-spin text-[#1F1F1D]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF9F6]">
      <Sidebar
        repoCount={me?.usage.repos_count ?? 0}
        interviewCount={me?.usage.interviews_count ?? 0}
        progressCount={me?.usage.completed_interviews_count ?? 0}
        onOpenRubric={() => setRubricOpen(true)}
      />

      <div className="lg:pl-64">
        <TopBar breadcrumb="Account & Settings" />

        <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <span className="inline-flex items-center rounded-full border border-[#E5E4DF] bg-white px-3 py-1 text-xs font-medium text-[#5C5C57]">
                Account Workspace
              </span>
              <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#1F1F1D] sm:text-3xl">
                Account &{" "}
                <span className="rounded-md bg-[#FDE68A] px-2 py-0.5">Settings</span>
              </h1>
            </div>

            {hasUnsavedChanges && (
              <div className="flex items-center gap-2 rounded-xl border border-[#F59E0B]/40 bg-[#FEFCE8] px-3.5 py-2 text-xs font-semibold text-[#92400E]">
                <span>Unsaved changes</span>
                <button
                  type="button"
                  onClick={() => {
                    if (me) {
                      setProfileForm(me.profile);
                      setPrefsForm(me.preferences);
                    }
                  }}
                  className="underline hover:text-[#1F1F1D]"
                >
                  Discard
                </button>
              </div>
            )}
          </div>

          {me && !me.migration_ready && (
            <div className="rounded-2xl border border-[#F59E0B]/50 bg-[#FEFCE8] p-4 text-sm text-[#92400E]">
              <strong>Database migration pending:</strong> Run{" "}
              <code>docs/migrations_002_settings.sql</code> in your Supabase SQL Editor so profile edits and defence defaults persist.
            </div>
          )}

          {actionMsg && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#86EFAC] bg-[#DCFCE7] px-4 py-3 text-sm font-medium text-[#15803D]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>{actionMsg}</span>
            </div>
          )}

          {actionErr && (
            <div className="flex items-center gap-2 rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] px-4 py-3 text-sm font-medium text-[#B91C1C]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{actionErr}</span>
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center rounded-2xl border border-[#E5E4DF] bg-white p-14 text-sm text-[#6B6B65]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Loading account settings...
            </div>
          ) : loadError || !me ? (
            <div className="rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2] p-6 text-sm text-[#B91C1C]">
              {loadError || "Could not load account."}
            </div>
          ) : (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Tab Rail */}
              <div className="space-y-1.5 lg:col-span-4">
                <div className="rounded-2xl border border-[#E5E4DF] bg-white p-2.5 space-y-1">
                  {TABS.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => handleTabSwitch(tab.id)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                          active
                            ? "bg-[#1F1F1D] text-white"
                            : "text-[#3F3F3B] hover:bg-[#FAF9F6]"
                        }`}
                      >
                        <span className="flex items-center gap-2.5">
                          <span
                            className={`inline-flex h-6 w-7 items-center justify-center rounded-md text-[11px] font-bold ${
                              active
                                ? "bg-white/15 text-white"
                                : `${tab.badgeBg} ${tab.badgeText}`
                            }`}
                          >
                            {tab.num}
                          </span>
                          <span>{tab.label}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tab Content */}
              <div className="lg:col-span-8">
                {activeTab === "profile" && (
                  <form
                    onSubmit={handleSaveProfile}
                    className="space-y-5 rounded-2xl border border-[#E5E4DF] bg-white p-6"
                  >
                    <div className="flex flex-wrap items-center gap-4 border-b border-[#E5E4DF] pb-5">
                      {profileForm.avatar_url ? (
                        <img
                          src={profileForm.avatar_url}
                          alt="Profile avatar"
                          className="h-16 w-16 rounded-2xl border border-[#E5E4DF] object-cover"
                        />
                      ) : (
                        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FDE68A] text-lg font-bold text-[#1F1F1D]">
                          {getInitials(profileForm.handle, me.email)}
                        </div>
                      )}

                      <div>
                        <p className="text-sm font-bold text-[#1F1F1D]">
                          {profileForm.handle || me.email}
                        </p>
                        <p className="text-xs text-[#6B6B65]">{me.email}</p>
                        <div className="mt-2 flex items-center gap-2">
                          <input
                            ref={avatarInputRef}
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            onChange={handleAvatarChange}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingAvatar}
                            onClick={() => avatarInputRef.current?.click()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E4DF] bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC] disabled:opacity-60"
                          >
                            {uploadingAvatar ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Upload className="h-3.5 w-3.5" />
                            )}
                            <span>{uploadingAvatar ? "Uploading..." : "Upload avatar"}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Handle / Display Name
                        </label>
                        <input
                          type="text"
                          value={profileForm.handle}
                          onChange={(e) =>
                            setProfileForm((p) => ({ ...p, handle: e.target.value }))
                          }
                          placeholder="priyanshi-dev"
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Role / Headline
                        </label>
                        <input
                          type="text"
                          value={profileForm.role_headline}
                          onChange={(e) =>
                            setProfileForm((p) => ({ ...p, role_headline: e.target.value }))
                          }
                          placeholder="CS Undergrad · Backend & AI"
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Org / University Tag
                        </label>
                        <input
                          type="text"
                          value={profileForm.org_tag}
                          onChange={(e) =>
                            setProfileForm((p) => ({ ...p, org_tag: e.target.value }))
                          }
                          placeholder="IIT / Final Year Capstone"
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Timezone
                        </label>
                        <select
                          value={profileForm.timezone}
                          onChange={(e) =>
                            setProfileForm((p) => ({ ...p, timezone: e.target.value }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        >
                          {TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>
                              {tz}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                        Bio
                      </label>
                      <textarea
                        rows={3}
                        maxLength={400}
                        value={profileForm.bio}
                        onChange={(e) =>
                          setProfileForm((p) => ({ ...p, bio: e.target.value }))
                        }
                        placeholder="Preparing for project defence and backend engineering interviews..."
                        className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-3 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                      />
                    </div>

                    <div className="grid gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4 text-xs sm:grid-cols-2">
                      <div>
                        <span className="font-semibold uppercase tracking-wide text-[#6B6B65]">
                          Account ID
                        </span>
                        <p className="mt-1 break-all font-mono text-[#1F1F1D]">{me.id}</p>
                      </div>
                      <div>
                        <span className="font-semibold uppercase tracking-wide text-[#6B6B65]">
                          Joined
                        </span>
                        <p className="mt-1 text-[#1F1F1D]">
                          {me.joined_at ? new Date(me.joined_at).toLocaleString() : "—"}
                        </p>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={saving || !isProfileDirty}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {saving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        <span>{saving ? "Saving..." : "Save Profile"}</span>
                      </button>
                    </div>
                  </form>
                )}

                {activeTab === "auth" && (
                  <div className="space-y-5 rounded-2xl border border-[#E5E4DF] bg-white p-6">
                    <div>
                      <h2 className="text-base font-bold text-[#1F1F1D]">
                        Connected Sign-In Providers
                      </h2>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {(["email", "google"] as const).map((provider) => {
                          const linked = me.providers.includes(provider);
                          return (
                            <span
                              key={provider}
                              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                                linked
                                  ? "bg-[#DCFCE7] text-[#15803D]"
                                  : "border border-[#E5E4DF] bg-[#FAF9F6] text-[#787872]"
                              }`}
                            >
                              <ShieldCheck className="h-3.5 w-3.5" />
                              <span className="capitalize">{provider}</span>
                              <span>· {linked ? "Connected" : "Not linked"}</span>
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    <div className="border-t border-[#E5E4DF] pt-5">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <h2 className="text-base font-bold text-[#1F1F1D]">Active Sessions</h2>
                        <button
                          type="button"
                          disabled={revoking}
                          onClick={handleRevokeSessions}
                          className="rounded-xl border border-[#FCA5A5] bg-[#FEE2E2] px-3.5 py-1.5 text-xs font-semibold text-[#B91C1C] hover:opacity-90 disabled:opacity-60"
                        >
                          {revoking ? "Revoking..." : "Revoke All Sessions"}
                        </button>
                      </div>

                      <div className="mt-3 space-y-2.5">
                        {me.sessions.map((s) => (
                          <div
                            key={s.id}
                            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4"
                          >
                            <div>
                              <p className="text-sm font-semibold text-[#1F1F1D]">{s.label}</p>
                              <p className="text-xs text-[#6B6B65]">
                                Provider: {s.provider} · Last active:{" "}
                                {s.last_active_at
                                  ? new Date(s.last_active_at).toLocaleString()
                                  : "Active now"}
                              </p>
                            </div>
                            <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-semibold text-[#15803D]">
                              Current
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#1F1F1D]">
                            Multi-Factor Authentication (MFA)
                          </p>
                          <p className="mt-0.5 text-xs text-[#6B6B65]">
                            Authenticator app & passkey enforcement for student accounts.
                          </p>
                        </div>
                        <span className="rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-semibold text-[#B45309]">
                          Coming soon
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-end border-t border-[#E5E4DF] pt-4">
                      <button
                        type="button"
                        onClick={handleSignOut}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
                      >
                        <LogOut className="h-4 w-4" />
                        <span>Sign Out of This Device</span>
                      </button>
                    </div>
                  </div>
                )}

                {activeTab === "defence" && (
                  <form
                    onSubmit={handleSavePreferences}
                    className="space-y-5 rounded-2xl border border-[#E5E4DF] bg-white p-6"
                  >
                    <div>
                      <h2 className="text-base font-bold text-[#1F1F1D]">
                        Adaptive Interview & Rubric Defaults
                      </h2>
                      <p className="mt-1 text-xs text-[#6B6B65]">
                        Control how the multi-turn AI agent probes your repository.
                      </p>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Question Depth
                        </label>
                        <select
                          value={prefsForm.question_depth}
                          onChange={(e) =>
                            setPrefsForm((p) => ({
                              ...p,
                              question_depth: e.target.value as UserPreferences["question_depth"],
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        >
                          <option value="standard">Standard (Practical)</option>
                          <option value="deep">Deep (Senior Trade-offs)</option>
                          <option value="principal">Principal (Failure Modes & Scale)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Rubric View Preference
                        </label>
                        <select
                          value={prefsForm.rubric_view}
                          onChange={(e) =>
                            setPrefsForm((p) => ({
                              ...p,
                              rubric_view: e.target.value as UserPreferences["rubric_view"],
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        >
                          <option value="detailed">Detailed (All 4 Bars + Feedback)</option>
                          <option value="compact">Compact Score Pills</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Code Evidence Detail
                        </label>
                        <select
                          value={prefsForm.code_evidence_detail}
                          onChange={(e) =>
                            setPrefsForm((p) => ({
                              ...p,
                              code_evidence_detail: e.target
                                .value as UserPreferences["code_evidence_detail"],
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#1F1F1D] focus:bg-white focus:outline-none"
                        >
                          <option value="snippet">Focused Snippet (Expandable)</option>
                          <option value="full_chunk">Full Retrieved Chunk</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Target Main Questions ({prefsForm.target_question_count})
                        </label>
                        <input
                          type="range"
                          min={3}
                          max={20}
                          value={prefsForm.target_question_count}
                          onChange={(e) => {
                            const nextVal = Number(e.target.value);
                            setPrefsForm((p) => ({
                              ...p,
                              target_question_count: nextVal,
                              adaptive_cap: Math.max(p.adaptive_cap, nextVal),
                            }));
                          }}
                          className="mt-3 w-full accent-[#1F1F1D]"
                        />
                        <p className="mt-1 text-[11px] text-[#6B6B65]">
                          Replaces fixed 5-question cap (3–20 main turns).
                        </p>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wide text-[#5C5C57]">
                          Adaptive Cap Including Follow-Ups ({prefsForm.adaptive_cap})
                        </label>
                        <input
                          type="range"
                          min={prefsForm.target_question_count}
                          max={30}
                          value={Math.max(prefsForm.target_question_count, prefsForm.adaptive_cap)}
                          onChange={(e) =>
                            setPrefsForm((p) => ({ ...p, adaptive_cap: Number(e.target.value) }))
                          }
                          className="mt-3 w-full accent-[#1F1F1D]"
                        />
                      </div>
                    </div>

                    <label className="flex items-center justify-between rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4">
                      <div>
                        <p className="text-sm font-semibold text-[#1F1F1D]">
                          Automatic Adaptive Follow-Up
                        </p>
                        <p className="text-xs text-[#6B6B65]">
                          Ask a targeted follow-up probe when an answer lacks code evidence or depth.
                        </p>
                      </div>
                      <input
                        type="checkbox"
                        checked={prefsForm.auto_follow_up}
                        onChange={(e) =>
                          setPrefsForm((p) => ({ ...p, auto_follow_up: e.target.checked }))
                        }
                        className="h-4 w-4 accent-[#1F1F1D]"
                      />
                    </label>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={saving || !isPrefsDirty}
                        className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {saving ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Save className="h-4 w-4" />
                        )}
                        <span>{saving ? "Saving..." : "Save Defence Defaults"}</span>
                      </button>
                    </div>
                  </form>
                )}

                {activeTab === "usage" && (
                  <div className="space-y-5 rounded-2xl border border-[#E5E4DF] bg-white p-6">
                    <div>
                      <h2 className="text-base font-bold text-[#1F1F1D]">
                        Live Workspace Usage
                      </h2>
                      <p className="mt-1 text-xs text-[#6B6B65]">
                        Computed directly from your indexed repositories, pgvector chunks, and interviews.
                      </p>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4">
                        <p className="text-xs font-medium text-[#6B6B65]">Repositories</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-[#1F1F1D]">
                          {me.usage.repos_count}
                        </p>
                        <p className="mt-1 text-[11px] text-[#15803D]">
                          {me.usage.ready_repos_count} ready
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4">
                        <p className="text-xs font-medium text-[#6B6B65]">Interviews</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-[#1F1F1D]">
                          {me.usage.interviews_count}
                        </p>
                        <p className="mt-1 text-[11px] text-[#5C5C57]">
                          {me.usage.completed_interviews_count} completed
                        </p>
                      </div>

                      <div className="rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4">
                        <p className="text-xs font-medium text-[#6B6B65]">pgvector Embeddings</p>
                        <p className="mt-1 text-2xl font-bold tabular-nums text-[#1F1F1D]">
                          {me.usage.embedding_vectors_count}
                        </p>
                        <p className="mt-1 text-[11px] text-[#5C5C57]">
                          ~{me.usage.estimated_vector_kb} KB (768-dim)
                        </p>
                      </div>
                    </div>

                    <div className="rounded-xl border border-[#E5E4DF] bg-[#FEFCE8] p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="rounded-full bg-[#FDE68A] px-2.5 py-0.5 text-xs font-bold text-[#1F1F1D]">
                            Student Free Plan
                          </span>
                          <p className="mt-2 text-sm font-semibold text-[#1F1F1D]">
                            $0 / month · Bring-your-own Supabase & Gemini keys
                          </p>
                        </div>
                        <span className="text-xs font-medium text-[#6B6B65]">
                          No invoices due
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === "danger" && (
                  <div className="space-y-6">
                    <form
                      onSubmit={handleSavePreferences}
                      className="space-y-4 rounded-2xl border border-[#E5E4DF] bg-white p-6"
                    >
                      <h2 className="text-base font-bold text-[#1F1F1D]">Notifications</h2>
                      {[
                        {
                          key: "notify_report_ready" as const,
                          title: "Interview report summaries",
                          desc: "Highlight completed defence reports on your dashboard.",
                        },
                        {
                          key: "notify_weak_topic_alerts" as const,
                          title: "Weak topic alerts (< 6.0 / 10)",
                          desc: "Flag recurring low-scoring architecture or security topics.",
                        },
                        {
                          key: "notify_weekly_digest" as const,
                          title: "Weekly practice digest",
                          desc: "Opt in for periodic practice reminders.",
                        },
                      ].map((item) => (
                        <label
                          key={item.key}
                          className="flex items-center justify-between rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] p-4"
                        >
                          <div>
                            <p className="text-sm font-semibold text-[#1F1F1D]">{item.title}</p>
                            <p className="text-xs text-[#6B6B65]">{item.desc}</p>
                          </div>
                          <input
                            type="checkbox"
                            checked={prefsForm[item.key]}
                            onChange={(e) =>
                              setPrefsForm((p) => ({ ...p, [item.key]: e.target.checked }))
                            }
                            className="h-4 w-4 accent-[#1F1F1D]"
                          />
                        </label>
                      ))}

                      <div className="flex justify-end">
                        <button
                          type="submit"
                          disabled={saving || !isPrefsDirty}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#1F1F1D] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          <Save className="h-4 w-4" />
                          <span>Save Notification Settings</span>
                        </button>
                      </div>
                    </form>

                    <div className="space-y-4 rounded-2xl border border-[#E5E4DF] bg-white p-6">
                      <h2 className="text-base font-bold text-[#1F1F1D]">Data & Cache</h2>
                      <div className="flex flex-wrap gap-3">
                        <button
                          type="button"
                          disabled={exporting}
                          onClick={handleExportData}
                          className="inline-flex items-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-4 py-2 text-sm font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC] disabled:opacity-60"
                        >
                          <Download className="h-4 w-4" />
                          <span>{exporting ? "Exporting..." : "Export All Data (JSON)"}</span>
                        </button>

                        <button
                          type="button"
                          disabled={clearingCache}
                          onClick={handleClearCache}
                          className="inline-flex items-center gap-2 rounded-xl border border-[#E5E4DF] bg-[#FAF9F6] px-4 py-2 text-sm font-semibold text-[#1F1F1D] hover:bg-[#F2F1EC] disabled:opacity-60"
                        >
                          <Eraser className="h-4 w-4" />
                          <span>{clearingCache ? "Clearing..." : "Clear Local Cache"}</span>
                        </button>
                      </div>
                    </div>

                    <form
                      onSubmit={handleDeleteAccount}
                      className="space-y-4 rounded-2xl border border-[#FCA5A5] bg-[#FEE2E2]/40 p-6"
                    >
                      <div className="flex items-center gap-2 text-[#B91C1C]">
                        <Trash2 className="h-4 w-4" />
                        <h2 className="text-base font-bold">Danger Zone — Delete Account</h2>
                      </div>
                      <p className="text-xs leading-relaxed text-[#5C5C57]">
                        Permanently removes your repositories, indexed code chunks, interviews, answers, profile, and Supabase Auth account. Type{" "}
                        <strong className="font-mono text-[#B91C1C]">DELETE</strong> below to confirm.
                      </p>
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          type="text"
                          value={deleteText}
                          onChange={(e) => setDeleteText(e.target.value)}
                          placeholder="Type DELETE"
                          className="w-48 rounded-xl border border-[#FCA5A5] bg-white px-3.5 py-2 text-sm text-[#1F1F1D] focus:border-[#B91C1C] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={deleting || deleteText.trim() !== "DELETE"}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#B91C1C] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
                          <span>Delete My Account</span>
                        </button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <RubricModal open={rubricOpen} onClose={() => setRubricOpen(false)} />
    </div>
  );
}
