// The cards of the About section in Settings.
import React from "react";
import { Avatar, Box, Card, CardActionArea, Typography } from "@mui/material";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";

const TEXT_SECONDARY = "text.secondary";

interface AuthorCardProps {
    avatarUrl?: string;
    name: string;
    title: string;
    profileUrl: string;
    iconText: string;
    iconColor: string;
}

interface RepoCardProps {
    name: string;
    description: string;
    url: string;
    icon: React.ReactNode;
    iconColor?: string;
}

export const AuthorCard: React.FC<AuthorCardProps> = ({
    avatarUrl,
    name,
    title,
    profileUrl,
    iconText,
    iconColor
}) => (
    <Card variant="outlined" sx={{ mb: 1 }}>
        <CardActionArea
            component="a"
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ p: 1.5, display: "flex", alignItems: "center", gap: 1.5 }}
        >
            <Avatar src={avatarUrl} sx={{ bgcolor: iconColor, width: 32, height: 32, fontSize: "0.875rem" }}>
                {iconText}
            </Avatar>
            <Box sx={{ flexGrow: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {name}
                </Typography>
                <Typography variant="caption" color={TEXT_SECONDARY}>
                    {title}
                </Typography>
            </Box>
            <OpenInNewIcon fontSize="small" sx={{ color: TEXT_SECONDARY }} />
        </CardActionArea>
    </Card>
);

export const RepoCard: React.FC<RepoCardProps> = ({ name, description, url, icon, iconColor = TEXT_SECONDARY }) => (
    <Card variant="outlined" sx={{ mb: 1 }}>
        <CardActionArea
            component="a"
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ p: 1.5, display: "flex", alignItems: "center", gap: 1.5 }}
        >
            <Box sx={{ color: iconColor }}>{icon}</Box>
            <Box sx={{ flexGrow: 1 }}>
                <Typography variant="body2" sx={{ fontWeight: 500 }}>
                    {name}
                </Typography>
                <Typography variant="caption" color={TEXT_SECONDARY}>
                    {description}
                </Typography>
            </Box>
            <OpenInNewIcon fontSize="small" sx={{ color: TEXT_SECONDARY }} />
        </CardActionArea>
    </Card>
);
