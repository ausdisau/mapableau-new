import React, { useEffect, useRef, useState } from "react";
import { Linking, Text, View } from "react-native";
import {
  censusComparisons,
  censusWebPath,
  parseCensusResult,
  type CensusResult,
} from "./census";
import { configuredMapAbleOrigin } from "./mapable";
import { Action, Card, Choice, Heading, Notice, S } from "./ui";

export function CensusCard() {
  const base = configuredMapAbleOrigin();
  const [expanded, setExpanded] = useState(false),
    [second, setSecond] = useState("16350");
  const [result, setResult] = useState<CensusResult | null>(null),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      const task = active.current;
      active.current = null;
      task?.abort();
    },
    [],
  );
  function cancel() {
    active.current?.abort();
    active.current = null;
    setBusy(false);
  }
  async function load() {
    if (!base) return;
    cancel();
    const task = new AbortController();
    active.current = task;
    setBusy(true);
    setResult(null);
    setError("");
    const timeout = setTimeout(() => task.abort(), 26000);
    try {
      const response = await fetch(
        base + "/api/abs/census?areas=10750," + second,
        {
          signal: task.signal,
          credentials: "omit",
          headers: { Accept: "application/json" },
        },
      );
      if (!response.ok) throw new Error("unavailable");
      const data = parseCensusResult(await response.json(), second);
      if (active.current === task) setResult(data);
    } catch {
      if (active.current === task)
        setError(
          "The comparison could not be loaded. You can retry or open the MapAble statistics page.",
        );
    } finally {
      clearTimeout(timeout);
      if (active.current === task) {
        active.current = null;
        setBusy(false);
      }
    }
  }
  function open(url: string) {
    void Linking.openURL(url).catch(() =>
      setError("The link could not be opened on this device."),
    );
  }
  return (
    <Card>
      <Heading level={2}>Western Sydney Census</Heading>
      <Action
        label={
          expanded
            ? "Close Census comparison"
            : "Compare assistance needs by council"
        }
        selected={expanded}
        onPress={() => {
          cancel();
          setExpanded(!expanded);
        }}
      />
      {expanded && (
        <>
          <Text selectable style={S.body}>
            2021 Census · All persons, all ages. Compare people who reported
            needing help with core activities.
          </Text>
          <Choice
            label="Compare Blacktown with"
            options={censusComparisons}
            value={second}
            onChange={(code) => {
              cancel();
              setSecond(code);
              setResult(null);
              setError("");
            }}
          />
          {base ? (
            <Action
              label={
                busy
                  ? "Loading Census figures"
                  : "Load Census figures from MapAble"
              }
              onPress={() => {
                void load();
              }}
              disabled={busy}
            />
          ) : (
            <Text selectable style={S.small}>
              In offline demo mode, you can open this comparison on the MapAble
              website.
            </Text>
          )}
          {!!error && (
            <Notice kind="error" live selectable>
              {error}
            </Notice>
          )}
          {result && (
            <View accessibilityLiveRegion="polite" style={{ gap: 8 }}>
              {result.areas.map((a) => (
                <View key={a.code}>
                  <Text selectable style={S.label}>
                    {a.name}
                  </Text>
                  <Text selectable style={S.body}>
                    People reporting a need:{" "}
                    {a.people?.toLocaleString("en-AU") ?? "Unavailable"}.
                    Residents:{" "}
                    {a.total?.toLocaleString("en-AU") ?? "Unavailable"}. Share:{" "}
                    {a.share === null
                      ? "Unavailable"
                      : a.share.toFixed(1) + "%"}
                    .
                  </Text>
                  {a.flags.length > 0 && (
                    <Text selectable style={S.small}>
                      ABS flags: {a.flags.join(", ")}
                    </Text>
                  )}
                </View>
              ))}
              <Text selectable style={S.small}>
                {result.saved ? "Saved ABS extract" : "Live ABS response"} ·
                Retrieved{" "}
                {new Date(result.retrieved).toLocaleDateString("en-AU", {
                  timeZone: "Australia/Sydney",
                })}
                . The denominator includes people who did not state an
                assistance need.
              </Text>
              <Action
                label="Open the ABS source query"
                onPress={() => open(result.sourceUrl)}
              />
            </View>
          )}
          <Action
            label="Open this comparison on the MapAble website"
            onPress={() =>
              open(
                (base ?? "https://mapable.com.au") +
                  censusWebPath +
                  "?first=10750&second=" +
                  second,
              )
            }
          />
        </>
      )}
    </Card>
  );
}
