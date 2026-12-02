import { config } from '../config';
import { logger } from '../lib/logger';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export async function sendEmail(message: EmailMessage): Promise<{ delivered: boolean }> {
  if (!config.emailEnabled) {
    if (config.isProduction) {
      throw new Error('RESEND_API_KEY is required to send email in production');
    }
    logger.info(
      { to: message.to, subject: message.subject, text: message.text },
      'email (dev transport)',
    );
    return { delivered: false };
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: config.EMAIL_FROM,
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    logger.error({ status: response.status, body }, 'resend delivery failed');
    throw new Error('邮件发送失败，请稍后再试');
  }
  return { delivered: true };
}

export { escapeHtml };

export function verificationEmail(name: string, url: string): EmailMessage {
  return {
    to: '',
    subject: '验证你的掌柜 AI 邮箱',
    text: `${name}，欢迎使用掌柜 AI。请在 24 小时内打开链接验证邮箱：${url}`,
    html: `<p>${escapeHtml(name)}，欢迎使用掌柜 AI。</p><p>请在 24 小时内点击链接验证邮箱：</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
  };
}

export function resetEmail(name: string, url: string): EmailMessage {
  return {
    to: '',
    subject: '重置掌柜 AI 密码',
    text: `${name}，请打开链接重置密码（1 小时内有效）：${url}`,
    html: `<p>${escapeHtml(name)}，请点击链接重置密码（1 小时内有效）：</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
  };
}

export function inviteEmail(inviter: string, orgName: string, url: string): EmailMessage {
  return {
    to: '',
    subject: `邀请你加入 ${orgName} · 掌柜 AI`,
    text: `${inviter} 邀请你加入 ${orgName}。请在 7 天内打开链接接受邀请：${url}`,
    html: `<p>${escapeHtml(inviter)} 邀请你加入 <strong>${escapeHtml(orgName)}</strong>。</p><p>请在 7 天内点击链接接受邀请：</p><p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>`,
  };
}
