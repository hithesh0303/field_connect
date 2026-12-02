import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { useFieldCollect } from '../context/FieldCollectContext';

export const AnalyticsMapView: React.FC = () => {
  const { analytics } = useFieldCollect();
  const [trendMode, setTrendMode] = useState<'daily' | 'monthly'>('daily');
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);

  const mapPoints = analytics?.mapPoints ?? [];

  useEffect(() => {
    if (!mapContainerRef.current) return;

    if (!mapInstanceRef.current) {
      const center: [number, number] =
        mapPoints.length > 0
          ? [mapPoints[0].latitude, mapPoints[0].longitude]
          : [17.15, 79.05];

      const map = L.map(mapContainerRef.current, {
        center,
        zoom: 9,
        scrollWheelZoom: false,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(map);

      mapInstanceRef.current = map;
    }

    const map = mapInstanceRef.current;

    // Clear existing circle markers
    map.eachLayer((layer) => {
      if (layer instanceof L.CircleMarker) {
        map.removeLayer(layer);
      }
    });

    const bounds: Array<[number, number]> = [];
    for (const pt of mapPoints) {
      const color =
        pt.latestStatus === 'conflict'
          ? '#B91C1C'
          : pt.latestStatus === 'flagged'
          ? '#D97706'
          : '#0F766E';

      const marker = L.circleMarker([pt.latitude, pt.longitude], {
        radius: 9,
        fillColor: color,
        color: '#FFFFFF',
        weight: 2,
        opacity: 1,
        fillOpacity: 0.9,
      }).addTo(map);

      // Build popup content safely via DOM nodes (zero raw HTML interpolation)
      const popupEl = document.createElement('div');
      popupEl.style.fontSize = '12px';
      popupEl.style.lineHeight = '1.45';

      const titleEl = document.createElement('div');
      titleEl.style.fontWeight = '700';
      titleEl.style.color = '#0f172a';
      titleEl.textContent = `${pt.householdCode} — ${pt.headName}`;

      const locEl = document.createElement('div');
      locEl.style.color = '#475569';
      locEl.textContent = `${pt.villageOrWard}, ${pt.district} · ${pt.memberCount} members`;

      const statEl = document.createElement('div');
      statEl.style.marginTop = '4px';
      statEl.style.fontFamily = 'monospace';
      statEl.style.fontSize = '11px';
      statEl.textContent = `GPS ${pt.latitude.toFixed(4)}, ${pt.longitude.toFixed(4)} · Status: ${pt.latestStatus}`;

      popupEl.appendChild(titleEl);
      popupEl.appendChild(locEl);
      popupEl.appendChild(statEl);

      marker.bindPopup(popupEl);
      bounds.push([pt.latitude, pt.longitude]);
    }

    if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 11);
    }

    return () => {};
  }, [mapPoints]);

  useEffect(() => {
    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, []);

  const kpis = analytics?.kpis;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <p className="text-xs font-medium text-teal-700">Module 4 · Geospatial &amp; Statistical Insights</p>
        <h1 className="mt-1 font-display text-2xl font-bold text-slate-900">
          Analytics Dashboard &amp; Household GPS Map
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Real-time submission trends, enumerator performance benchmarks, survey completion ratios, and OpenStreetMap household distribution.
        </p>
      </div>

      {/* Compact KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Total Households</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis?.totalHouseholds ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Completed Surveys</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-teal-700 tabular-nums">
            {kpis?.completedSurveys ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Active Enumerators</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {kpis?.activeEnumerators ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="text-xs text-slate-500">Mean Quality Score</div>
          <div className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {kpis?.avgQualityScore ?? 100}%
          </div>
        </div>
      </div>

      {/* Interactive Leaflet.js + OpenStreetMap Household Distribution Map */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Household GPS Distribution Map (Leaflet.js + OpenStreetMap)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click any verified cluster marker to inspect household code, village, member count, and survey sync status.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span>
              <strong className="text-teal-700">●</strong> Verified / Registered
            </span>
            <span>
              <strong className="text-amber-600">●</strong> Quality Flagged
            </span>
            <span>
              <strong className="text-red-700">●</strong> Sync Conflict
            </span>
          </div>
        </div>
        <div ref={mapContainerRef} className="h-[380px] w-full bg-slate-100" />
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Daily / Monthly Survey Submission Trend */}
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                {trendMode === 'daily'
                  ? '7-Day Survey Collection Trend'
                  : '6-Month Survey Collection Trend'}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {trendMode === 'daily'
                  ? 'Daily total submissions compared against verified and flagged records'
                  : 'Monthly household survey volume compared against verified and flagged records'}
              </p>
            </div>
            <div className="inline-flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setTrendMode('daily')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  trendMode === 'daily'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Daily (7d)
              </button>
              <button
                type="button"
                onClick={() => setTrendMode('monthly')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  trendMode === 'monthly'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly (6m)
              </button>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={
                  trendMode === 'daily'
                    ? (analytics?.dailyTrends ?? []).map((d) => ({
                        label: d.date,
                        submissions: d.submissions,
                        verified: d.verified,
                        flagged: d.flagged,
                      }))
                    : (analytics?.monthlyTrends ?? []).map((m) => ({
                        label: m.month,
                        submissions: m.submissions,
                        verified: m.verified,
                        flagged: m.flagged,
                      }))
                }
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Area
                  type="monotone"
                  dataKey="submissions"
                  name="Total Submissions"
                  stroke="#0F766E"
                  fill="#CCFBF1"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="verified"
                  name="Verified / Synced"
                  stroke="#15803D"
                  fill="#DCFCE7"
                  strokeWidth={2}
                />
                <Area
                  type="monotone"
                  dataKey="flagged"
                  name="Flagged / Conflict"
                  stroke="#B91C1C"
                  fill="#FEE2E2"
                  strokeWidth={2}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Enumerator Performance Chart */}
        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Enumerator Performance vs. Quota
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 mb-4">
            Completed interviews and quality scores by field enumerator
          </p>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.enumeratorPerformance ?? []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="completed" name="Completed" fill="#0F766E" radius={[4, 4, 0, 0]} />
                <Bar dataKey="target" name="Target Quota" fill="#CBD5E1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Survey Completion Chart & Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Survey Completion Statistics
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Average mandatory completion percentage and response volume per active survey instrument
          </p>
        </div>
        {(analytics?.surveyBreakdown ?? []).length > 0 && (
          <div className="p-5 border-b border-slate-200">
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics?.surveyBreakdown ?? []}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="code" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="pct" domain={[0, 100]} unit="%" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis yAxisId="cnt" orientation="right" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar
                    yAxisId="pct"
                    dataKey="avgCompletion"
                    name="Avg Completion (%)"
                    fill="#0F766E"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    yAxisId="cnt"
                    dataKey="responses"
                    name="Total Responses"
                    fill="#94A3B8"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="px-5 py-3">Survey Instrument</th>
                <th className="px-4 py-3">Code</th>
                <th className="px-4 py-3 text-right">Total Responses</th>
                <th className="px-5 py-3 text-right">Average Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(analytics?.surveyBreakdown ?? []).map((item) => (
                <tr key={item.code}>
                  <td className="px-5 py-3 font-medium text-slate-900">{item.title}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{item.code}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                    {item.responses}
                  </td>
                  <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-teal-700 tabular-nums">
                    {item.avgCompletion}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
