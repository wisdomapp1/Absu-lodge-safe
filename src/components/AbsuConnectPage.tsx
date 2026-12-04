import React, { useState } from 'react';
import {
  ArrowLeft,
  BellRing,
  Camera,
  Clock,
  ExternalLink,
  Gamepad2,
  Globe,
  HeartHandshake,
  MessageCircle,
  Smartphone,
  UserPlus,
  Users,
} from 'lucide-react';
import absuConnectCampusImg from '../assets/images/absu_connect_campus_1796190156965.jpg';
import { getAbsuConnectLinks } from '../config/absuConnect';
import { useMarketplace } from '../context/MarketplaceContext';

interface ConnectFeature {
  number: string;
  title: string;
  description: string;
  spanClass: string;
  icon: React.ReactNode;
}

const ABSU_CONNECT_FEATURES: ConnectFeature[] = [
  {
    number: '01',
    title: 'Connect with other ABSU students',
    description:
      'Stay linked with coursemates, faculty peers, and fellow students living across Uturu, School Gate, and Inside School.',
    spanClass: 'lg:col-span-6',
    icon: <Users className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '02',
    title: 'Discover students and make friends',
    description:
      'Explore student profiles across departments and hostels so settling into Abia State University feels welcoming from day one.',
    spanClass: 'lg:col-span-6',
    icon: <UserPlus className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '03',
    title: 'Share posts, pictures and experiences',
    description:
      'Post campus moments, study wins, hostel photos, and daily Uturu experiences with the wider student feed.',
    spanClass: 'lg:col-span-4',
    icon: <Camera className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '04',
    title: 'Chat privately with friends',
    description:
      'Keep one-on-one conversations flowing privately with friends, project partners, and neighbors.',
    spanClass: 'lg:col-span-4',
    icon: <MessageCircle className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '05',
    title: 'Receive notifications and stay updated',
    description:
      'Get timely alerts when friends reply, react to your posts, message you, or share campus activity.',
    spanClass: 'lg:col-span-4',
    icon: <BellRing className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '06',
    title: 'Enjoy social games and interact with friends',
    description:
      'Unwind between lectures with interactive social games and friendly campus hangouts.',
    spanClass: 'lg:col-span-5',
    icon: <Gamepad2 className="w-5 h-5 text-[#16A34A]" />,
  },
  {
    number: '07',
    title: 'Build connections within the ABSU student community',
    description:
      'Grow real, lasting friendships across faculties and graduating sets throughout your years at ABSU Uturu.',
    spanClass: 'lg:col-span-7',
    icon: <HeartHandshake className="w-5 h-5 text-[#16A34A]" />,
  },
];

export function AbsuConnectPage() {
  const { setActivePage } = useMarketplace();
  const [imageFailed, setImageFailed] = useState(false);

  const links = getAbsuConnectLinks();

  return (
    <div className="bg-white text-[#111827]">
      {/* Section 1: Campus Social Hero Proposition */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-emerald-50/60 via-white to-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
          <div>
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-[#16A34A] transition-colors whitespace-nowrap"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back to ABSU LodgeSafe</span>
            </button>
          </div>

          <div className="grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
              <div className="space-y-4">
                <p className="text-xs font-semibold text-[#16A34A]">
                  Campus Social Platform · Abia State University, Uturu
                </p>
                <h1 className="text-[clamp(2.25rem,4vw,3.5rem)] font-display font-bold tracking-tight text-[#111827] leading-[1.08] max-w-xl text-balance">
                  Meet ABSU Connect
                </h1>
                <p className="text-lg sm:text-xl font-display font-semibold text-[#15803D]">
                  Your Campus. Your People. Your Community.
                </p>
                <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
                  ABSU Connect is a social platform built for students of Abia State University, Uturu. It gives students a place to connect with friends, discover other students, share experiences, communicate and enjoy their campus social life.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <a
                  href="#get-absu-connect"
                  className="min-h-[48px] inline-flex items-center gap-2 px-6 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Explore Website &amp; App</span>
                </a>
                <button
                  type="button"
                  onClick={() => setActivePage('home')}
                  className="min-h-[48px] inline-flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 hover:border-[#16A34A] text-slate-800 text-sm font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Browse Uturu Lodges</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="relative h-64 sm:h-80 lg:h-full rounded-2xl overflow-hidden border border-slate-200 bg-emerald-50">
                {!imageFailed ? (
                  <img
                    src={absuConnectCampusImg}
                    alt="Students smiling and connecting together on the Abia State University Uturu campus walkway"
                    referrerPolicy="no-referrer"
                    onError={() => setImageFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center bg-gradient-to-br from-emerald-50 to-slate-100 space-y-3">
                    <Users className="w-10 h-10 text-[#16A34A]" />
                    <p className="text-base font-display font-bold text-[#111827]">
                      ABSU Connect
                    </p>
                    <p className="text-xs text-slate-600 max-w-xs">
                      Your Campus. Your People. Your Community.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Core Capabilities / Bento Grid of 7 Features */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-8">
        <div className="max-w-2xl space-y-2">
          <p className="text-xs font-semibold text-[#16A34A]">Campus Social Experience</p>
          <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[#111827] text-balance">
            Built for everyday student life across Uturu
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">
            While ABSU LodgeSafe helps you secure verified accommodation, ABSU Connect brings students together beyond the hostel gate.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {ABSU_CONNECT_FEATURES.map((feat) => (
            <div
              key={feat.number}
              className={`${feat.spanClass} min-w-0 bg-slate-50/70 border border-slate-200 rounded-2xl p-6 flex flex-col justify-between gap-4`}
            >
              <div className="flex items-center justify-between gap-4">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center shrink-0">
                  {feat.icon}
                </div>
                <span className="text-xs font-mono font-semibold text-slate-400 tabular-nums">
                  {feat.number}
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base font-display font-bold text-[#111827]">
                  {feat.title}
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">{feat.description}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: Two Primary Conversion Options */}
      <section
        id="get-absu-connect"
        className="border-t border-slate-200 bg-slate-50 pt-14 pb-24"
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-semibold text-[#16A34A]">Join ABSU Connect</p>
            <h2 className="text-2xl sm:text-3xl font-display font-bold tracking-tight text-[#111827]">
              Choose how you want to join the community
            </h2>
            <p className="text-sm text-slate-600">
              No ABSU Lodge account is required to visit ABSU Connect or get the Android application.
            </p>
          </div>

          <div className="grid md:grid-cols-2 gap-6 items-stretch">
            {/* OPTION A — CHECK OUT ABSU CONNECT */}
            <div className="min-w-0 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <Globe className="w-5 h-5 text-[#16A34A]" />
                </div>
                <p className="text-xs font-semibold text-[#16A34A]">
                  Web Community Access
                </p>
                <h3 className="text-xl font-display font-bold text-[#111827]">
                  Check Out ABSU Connect Online
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Open the official ABSU Connect website in a new browser tab to explore student profiles, campus posts, and community conversations.
                </p>
              </div>

              <div className="space-y-2.5">
                {links.website.configured && links.website.url ? (
                  <a
                    href={links.website.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 sm:px-6 py-3 bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold rounded-xl transition-colors text-center"
                  >
                    <span>Visit ABSU Connect</span>
                    <ExternalLink className="w-4 h-4 shrink-0" />
                  </a>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 sm:px-6 py-3 bg-slate-100 text-slate-600 border border-slate-200 text-sm font-bold rounded-xl cursor-not-allowed text-center"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-slate-500" />
                      <span>Visit ABSU Connect — Coming Soon</span>
                    </button>
                    <p className="text-xs text-slate-500">
                      The official ABSU Connect website link has not been published yet and will activate automatically once configured.
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* OPTION B — DOWNLOAD THE ABSU CONNECT APP */}
            <div className="min-w-0 bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <div className="w-11 h-11 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center">
                  <Smartphone className="w-5 h-5 text-[#16A34A]" />
                </div>
                <p className="text-xs font-semibold text-[#16A34A]">
                  Android Mobile App
                </p>
                <h3 className="text-xl font-display font-bold text-[#111827]">
                  Get ABSU Connect on Android
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Want to enjoy ABSU Connect directly on your Android phone? Download the app and join the community.
                </p>
              </div>

              <div className="space-y-2.5">
                {links.download.configured && links.download.url ? (
                  <a
                    href={links.download.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 sm:px-6 py-3 bg-[#111827] hover:bg-slate-800 text-white text-sm font-bold rounded-xl transition-colors text-center"
                  >
                    <Smartphone className="w-4 h-4 shrink-0" />
                    <span>Download ABSU Connect App</span>
                  </a>
                ) : (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 sm:px-6 py-3 bg-slate-100 text-slate-600 border border-slate-200 text-sm font-bold rounded-xl cursor-not-allowed text-center"
                    >
                      <Clock className="w-4 h-4 shrink-0 text-slate-500" />
                      <span>Download ABSU Connect App — Coming Soon</span>
                    </button>
                    <p className="text-xs text-slate-500">
                      Android app download is currently coming soon. Once the official download link is added, this button will launch the installer directly.
                    </p>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="border-t border-slate-200 pt-6 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-500">
              Looking for a verified room near campus instead? Return to ABSU LodgeSafe anytime.
            </p>
            <button
              type="button"
              onClick={() => setActivePage('home')}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#16A34A] hover:underline"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Return to ABSU LodgeSafe Marketplace</span>
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
