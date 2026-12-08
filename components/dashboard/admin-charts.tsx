"use client";

import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export interface MonthlyTrendPoint {
  month: string;
  rate: number;
  markedSessions: number;
}

export function MonthlyTrendChart({ data }: { data: MonthlyTrendPoint[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Monthly Attendance Trend</CardTitle>
        <CardDescription>Average marked attendance percentage over recent months</CardDescription>
      </CardHeader>
      <CardContent>
        {data.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#4C5B4E]">
            Not enough marked session history to chart monthly trends yet.
          </p>
        ) : (
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#D2C3A8" />
                <XAxis dataKey="month" tick={{ fontSize: 12, fill: "#4C5B4E" }} />
                <YAxis domain={[0, 100]} unit="%" tick={{ fontSize: 12, fill: "#4C5B4E" }} />
                <Tooltip
                  formatter={(value) => [`${value}%`, "Attendance"]}
                  contentStyle={{
                    borderRadius: "0.75rem",
                    borderColor: "#C4B397",
                    backgroundColor: "#E6DAC4",
                  }}
                />
                <Line
                  type="monotone"
                  dataKey="rate"
                  stroke="#39563E"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: "#739476" }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function PresentAbsentDistributionChart({
  present,
  absent,
  subtitle,
}: {
  present: number;
  absent: number;
  subtitle: string;
}) {
  const chartData = [
    { name: "Present", value: present, color: "#739476" },
    { name: "Absent", value: absent, color: "#B85C5C" },
  ].filter((item) => item.value > 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Present vs Absent Distribution</CardTitle>
        <CardDescription>{subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        {chartData.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#4C5B4E]">
            No attendance entries recorded for this selection yet.
          </p>
        ) : (
          <div className="flex flex-col items-center gap-4 sm:flex-row">
            <div className="h-52 w-full sm:w-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={chartData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={76}
                    paddingAngle={2}
                  >
                    {chartData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap gap-3 sm:flex-col">
              <div className="flex items-center gap-2 text-sm">
                <span className="h-3 w-3 rounded-full bg-[#739476]" />
                <span className="text-[#4C5B4E]">Present:</span>
                <span className="font-semibold text-[#39563E]">{present}</span>
              </div>
              <div className="flex items-center gap-2 text-sm">
                <span className="h-3 w-3 rounded-full bg-[#B85C5C]" />
                <span className="text-[#4C5B4E]">Absent:</span>
                <span className="font-semibold text-[#853535]">{absent}</span>
              </div>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
