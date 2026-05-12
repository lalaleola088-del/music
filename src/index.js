import "dotenv/config";
import {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  SlashCommandBuilder,
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} from "discord.js";

import { Kazagumo } from "kazagumo";
import { Connectors } from "shoukaku";

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;

const LAVALINK_HOST = process.env.LAVALINK_HOST;
const LAVALINK_PORT = Number(process.env.LAVALINK_PORT || 2333);
const LAVALINK_PASSWORD = process.env.LAVALINK_PASSWORD;
const LAVALINK_SECURE = process.env.LAVALINK_SECURE === "true";

const MUSIC_CHANNEL_NAME = "🎵ㆍ노래채널";
const guildData = new Map();

if (!TOKEN || !CLIENT_ID || !LAVALINK_HOST || !LAVALINK_PASSWORD) {
  console.error(".env 설정이 부족합니다. DISCORD_TOKEN, CLIENT_ID, LAVALINK_HOST, LAVALINK_PASSWORD를 확인하세요.");
  process.exit(1);
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildVoiceStates,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel]
});

const kazagumo = new Kazagumo(
  {
    defaultSearchEngine: "youtube",
    send: (guildId, payload) => {
      const guild = client.guilds.cache.get(guildId);
      if (guild) guild.shard.send(payload);
    }
  },
  new Connectors.DiscordJS(client),
  [
    {
      name: "railway-lavalink",
      url: `${LAVALINK_HOST}:${LAVALINK_PORT}`,
      auth: LAVALINK_PASSWORD,
      secure: LAVALINK_SECURE
    }
  ]
);

function getData(guildId) {
  if (!guildData.has(guildId)) {
    guildData.set(guildId, {
      musicChannelId: null,
      dashboardMessageId: null,
      autoplay: true,
      lastTracks: [],
      currentRequester: null
    });
  }
  return guildData.get(guildId);
}

function getTrackTitle(track) {
  return track?.title || track?.info?.title || "알 수 없는 노래";
}

function getTrackUri(track) {
  return track?.uri || track?.info?.uri || null;
}

function getTrackThumbnail(track) {
  return track?.thumbnail || track?.info?.artworkUrl || track?.info?.thumbnail || null;
}

function getIdleEmbed() {
  return new EmbedBuilder()
    .setColor(0x2f3136)
    .setAuthor({
      name: client.user.username,
      iconURL: client.user.displayAvatarURL()
    })
    .setTitle("노래봇 대기중")
    .setDescription("이 채널에 노래 이름이나 유튜브 링크를 입력하면 바로 재생됩니다.")
    .setImage(client.user.displayAvatarURL({ size: 512 }))
    .setThumbnail(client.user.displayAvatarURL())
    .setFooter({ text: "자동재생 ON / 음악 대기중" });
}

function getPlayingEmbed(track, requester, autoplay) {
  const title = getTrackTitle(track);
  const uri = getTrackUri(track);
  const thumbnail = getTrackThumbnail(track) || client.user.displayAvatarURL({ size: 512 });

  return new EmbedBuilder()
    .setColor(0x5865f2)
    .setAuthor({
      name: requester?.username || requester?.globalName || client.user.username,
      iconURL: requester?.displayAvatarURL?.() || client.user.displayAvatarURL()
    })
    .setTitle(`🎶 ${title}`)
    .setURL(uri)
    .setDescription("현재 재생중")
    .setImage(thumbnail)
    .setThumbnail(client.user.displayAvatarURL())
    .setFooter({ text: autoplay ? "자동재생 ON" : "자동재생 OFF" });
}

function getMainButtons(autoplay) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("music_skip")
        .setEmoji("⏭️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("music_stop")
        .setEmoji("⏹️")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("music_pause")
        .setEmoji("⏯️")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("music_queue")
        .setEmoji("📜")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("music_autoplay")
        .setEmoji(autoplay ? "🔁" : "➡️")
        .setStyle(autoplay ? ButtonStyle.Success : ButtonStyle.Secondary)
    )
  ];
}

async function updateDashboard(guild, track = null, requester = null) {
  const data = getData(guild.id);
  if (!data.musicChannelId || !data.dashboardMessageId) return;

  const channel = guild.channels.cache.get(data.musicChannelId);
  if (!channel) return;

  const message = await channel.messages.fetch(data.dashboardMessageId).catch(() => null);
  if (!message) return;

  const embed = track ? getPlayingEmbed(track, requester, data.autoplay) : getIdleEmbed();

  await message.edit({
    embeds: [embed],
    components: getMainButtons(data.autoplay)
  }).catch(() => {});
}

async function createOrFindMusicChannel(guild) {
  let channel = guild.channels.cache.find(
    ch => ch.name === MUSIC_CHANNEL_NAME && ch.type === ChannelType.GuildText
  );

  if (!channel) {
    channel = await guild.channels.create({
      name: MUSIC_CHANNEL_NAME,
      type: ChannelType.GuildText,
      topic: "노래 이름이나 유튜브 링크를 입력하면 자동으로 재생됩니다."
    });
  }

  return channel;
}

async function playMusic(message, query) {
  const voiceChannel = message.member?.voice?.channel;

  await message.delete().catch(() => {});

  if (!voiceChannel) {
    const warn = await message.channel.send("먼저 음성채널에 들어가줘.");
    setTimeout(() => warn.delete().catch(() => {}), 3000);
    return;
  }

  const data = getData(message.guild.id);

  const player = await kazagumo.createPlayer({
    guildId: message.guild.id,
    textId: message.channel.id,
    voiceId: voiceChannel.id,
    shardId: message.guild.shardId,
    deaf: true
  });

  const result = await kazagumo.search(query, { requester: message.author });

  if (!result.tracks.length) {
    const warn = await message.channel.send("노래를 찾지 못했어.");
    setTimeout(() => warn.delete().catch(() => {}), 3000);
    return;
  }

  const track = result.tracks[0];
  data.currentRequester = message.author;
  player.queue.add(track);

  if (!player.playing && !player.paused) {
    await player.play();
  }

  const ok = await message.channel.send(`✅ 대기열에 추가됨: **${getTrackTitle(track)}**`);
  setTimeout(() => ok.delete().catch(() => {}), 2500);
}

async function autoplayNext(player, oldTrack) {
  const data = getData(player.guildId);
  if (!data.autoplay || !oldTrack) return;

  const oldTitle = getTrackTitle(oldTrack);
  const oldAuthor = oldTrack.author || oldTrack.info?.author || "";

  const result = await kazagumo.search(`${oldAuthor} ${oldTitle} 비슷한 노래`, {
    requester: data.currentRequester || client.user
  });

  const nextTrack = result.tracks.find(t => getTrackTitle(t) !== oldTitle);
  if (!nextTrack) return;

  player.queue.add(nextTrack);

  if (!player.playing && !player.paused) {
    await player.play();
  }
}

client.once("ready", async () => {
  console.log(`${client.user.tag} 로그인 완료`);

  const commands = [
    new SlashCommandBuilder()
      .setName("노래채널생성")
      .setDescription("음악 전용 채널과 고정 음악 임베드를 생성합니다.")
      .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
      .toJSON()
  ];

  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commands });

  console.log("슬래시 명령어 등록 완료");
});

client.on("interactionCreate", async interaction => {
  if (interaction.isChatInputCommand()) {
    if (interaction.commandName === "노래채널생성") {
      const data = getData(interaction.guild.id);
      const channel = await createOrFindMusicChannel(interaction.guild);

      const oldMsg = data.dashboardMessageId
        ? await channel.messages.fetch(data.dashboardMessageId).catch(() => null)
        : null;

      const dashboard = oldMsg || await channel.send({
        embeds: [getIdleEmbed()],
        components: getMainButtons(true)
      });

      data.musicChannelId = channel.id;
      data.dashboardMessageId = dashboard.id;
      data.autoplay = true;

      return interaction.reply({
        content: `음악 전용 채널을 만들었어: ${channel}`,
        ephemeral: true
      });
    }
  }

  if (!interaction.isButton() && !interaction.isStringSelectMenu()) return;

  const player = kazagumo.players.get(interaction.guild.id);
  const data = getData(interaction.guild.id);

  if (interaction.customId === "music_skip") {
    if (!player) return interaction.reply({ content: "재생중인 노래가 없어.", ephemeral: true });
    await player.skip();
    return interaction.reply({ content: "⏭️ 스킵했어.", ephemeral: true });
  }

  if (interaction.customId === "music_stop") {
    if (!player) return interaction.reply({ content: "재생중인 노래가 없어.", ephemeral: true });
    player.destroy();
    await updateDashboard(interaction.guild, null, null);
    return interaction.reply({ content: "⏹️ 정지했어.", ephemeral: true });
  }

  if (interaction.customId === "music_pause") {
    if (!player) return interaction.reply({ content: "재생중인 노래가 없어.", ephemeral: true });
    player.pause(!player.paused);
    return interaction.reply({
      content: player.paused ? "⏸️ 일시정지했어." : "▶️ 다시 재생했어.",
      ephemeral: true
    });
  }

  if (interaction.customId === "music_autoplay") {
    data.autoplay = !data.autoplay;
    await updateDashboard(interaction.guild, player?.queue?.current, data.currentRequester);
    return interaction.reply({
      content: data.autoplay ? "🔁 자동재생을 켰어." : "➡️ 자동재생을 껐어.",
      ephemeral: true
    });
  }

  if (interaction.customId === "music_queue") {
    if (!player || !player.queue.length) {
      return interaction.reply({ content: "대기열이 비어있어.", ephemeral: true });
    }

    const queueText = player.queue
      .map((track, index) => `${index + 1}. ${getTrackTitle(track)}`)
      .slice(0, 10)
      .join("\n");

    return interaction.reply({
      content: `📜 **대기열**\n${queueText}`,
      components: [
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId("queue_shuffle")
            .setLabel("대기열 섞기")
            .setEmoji("🔀")
            .setStyle(ButtonStyle.Secondary),
          new ButtonBuilder()
            .setCustomId("queue_delete_open")
            .setLabel("대기열 삭제")
            .setEmoji("🗑️")
            .setStyle(ButtonStyle.Danger)
        )
      ],
      ephemeral: true
    });
  }

  if (interaction.customId === "queue_shuffle") {
    if (!player || !player.queue.length) {
      return interaction.reply({ content: "섞을 대기열이 없어.", ephemeral: true });
    }
    player.queue.shuffle();
    return interaction.reply({ content: "🔀 대기열을 섞었어.", ephemeral: true });
  }

  if (interaction.customId === "queue_delete_open") {
    if (!player || !player.queue.length) {
      return interaction.reply({ content: "삭제할 대기열이 없어.", ephemeral: true });
    }

    const options = player.queue.slice(0, 25).map((track, index) => ({
      label: `${index + 1}. ${getTrackTitle(track).slice(0, 80)}`,
      value: String(index)
    }));

    return interaction.reply({
      content: "삭제할 노래를 골라줘.",
      components: [
        new ActionRowBuilder().addComponents(
          new StringSelectMenuBuilder()
            .setCustomId("queue_delete_select")
            .setPlaceholder("삭제할 노래 선택")
            .addOptions(options)
        )
      ],
      ephemeral: true
    });
  }

  if (interaction.customId === "queue_delete_select") {
    if (!player || !player.queue.length) {
      return interaction.reply({ content: "삭제할 대기열이 없어.", ephemeral: true });
    }

    const index = Number(interaction.values[0]);
    const removed = player.queue[index];
    player.queue.splice(index, 1);

    return interaction.reply({
      content: `🗑️ 삭제했어: **${getTrackTitle(removed)}**`,
      ephemeral: true
    });
  }
});

client.on("messageCreate", async message => {
  if (message.author.bot || !message.guild) return;

  const data = getData(message.guild.id);
  if (!data.musicChannelId) return;
  if (message.channel.id !== data.musicChannelId) return;

  const query = message.content.trim();
  if (!query) return;

  await playMusic(message, query);
});

kazagumo.on("playerStart", async (player, track) => {
  const guild = client.guilds.cache.get(player.guildId);
  if (!guild) return;

  const data = getData(player.guildId);
  data.lastTracks.push(track);
  if (data.lastTracks.length > 20) data.lastTracks.shift();

  await updateDashboard(guild, track, data.currentRequester);
});

kazagumo.on("playerEnd", async (player, track) => {
  if (!player.queue.length) {
    await autoplayNext(player, track);
  }
});

kazagumo.on("playerEmpty", async player => {
  const guild = client.guilds.cache.get(player.guildId);
  if (!guild) return;

  const data = getData(player.guildId);

  if (data.autoplay && data.lastTracks.length) {
    await autoplayNext(player, data.lastTracks[data.lastTracks.length - 1]);
    return;
  }

  await updateDashboard(guild, null, null);
});

client.on("voiceStateUpdate", async oldState => {
  const guild = oldState.guild;
  const player = kazagumo.players.get(guild.id);
  if (!player) return;

  const botVoice = guild.members.me?.voice?.channel;
  if (!botVoice) return;

  const humans = botVoice.members.filter(m => !m.user.bot);
  if (humans.size === 0) {
    setTimeout(() => {
      const freshBotVoice = guild.members.me?.voice?.channel;
      if (!freshBotVoice) return;

      const freshHumans = freshBotVoice.members.filter(m => !m.user.bot);
      if (freshHumans.size === 0) {
        player.destroy();
        updateDashboard(guild, null, null);
      }
    }, 10000);
  }
});

client.login(TOKEN);
