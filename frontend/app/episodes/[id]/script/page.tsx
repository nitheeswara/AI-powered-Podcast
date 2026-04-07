import React from "react";
import { redirect } from "next/navigation";

type EpisodeScriptRedirectPageProps = {
  params: {
    id: string;
  };
};

export default function EpisodeScriptRedirectPage({ params }: EpisodeScriptRedirectPageProps) {
  const { id: episodeId } = React.use(params as any) as { id: string };
  redirect(`/episodes/${episodeId}`);
}
