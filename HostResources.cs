using WebWayCMS.Forms.Localization;

[assembly: CmsStrings("Integration-Host.Resources.HostResources")]

namespace WebWayCMS.TestHost;

/// <summary>
/// Marker for the host's own string resource (<c>Resources/HostResources.{culture}.resx</c>, keyed by the English text):
/// the translations of the host's type and widget names, its <c>[FormProperty]</c> texts and its segment axis labels.
/// The admin finds every assembly marked with <see cref="CmsStringsAttribute"/>, so a host needs nothing else.
/// </summary>
public sealed class HostResources;
